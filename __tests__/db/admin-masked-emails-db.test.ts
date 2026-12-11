/**
 * Story 81: migration 118 run against a real Postgres (PGlite).
 * An admin's own session sees masked addresses and no raw email log;
 * the full address is only reachable with the service role.
 */
import { describe, it, expect, beforeAll } from "vitest"
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"

const ADMIN = "00000000-0000-0000-0000-00000000000a"
const DANI = "00000000-0000-0000-0000-00000000000d"

// Just enough of the live schema: profiles with email, is_admin(), email_logs
// with its old admin policy, admin_profiles as migration 082 made it.
const LIVE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE TABLE profiles (
  id uuid PRIMARY KEY, name text, username text, email text, phone text,
  parental_email text, is_admin boolean DEFAULT false, role text DEFAULT 'user',
  marketing_consent boolean DEFAULT false, created_at timestamptz DEFAULT now()
);
CREATE FUNCTION is_admin(user_uuid uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN RETURN EXISTS (SELECT 1 FROM profiles WHERE id = user_uuid AND (is_admin = true OR role = 'admin')); END; $$;
CREATE VIEW admin_profiles WITH (security_barrier = true) AS SELECT * FROM profiles WHERE is_admin(auth.uid());
GRANT SELECT ON admin_profiles TO authenticated;
GRANT SELECT (id, name, username, is_admin, role, created_at) ON profiles TO anon, authenticated;

CREATE TABLE email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, recipient_email text, email_type text,
  subject text, status text, error_message text, metadata jsonb, resend_id text,
  delivered_at timestamptz, opened_at timestamptz, clicked_at timestamptz, bounced_at timestamptz,
  complained_at timestamptz, created_at timestamptz DEFAULT now()
);
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view all email logs" ON email_logs FOR SELECT
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND (profiles.is_admin = true OR profiles.role = 'admin')));
GRANT SELECT ON email_logs TO authenticated;

INSERT INTO profiles (id, name, username, email, parental_email, is_admin) VALUES
  ('${ADMIN}', 'sid', 'sid', 'sid@tinerary.com', null, true),
  ('${DANI}', 'dani', 'dani', 'dani@utsa.edu', 'mom@utsa.edu', false);
INSERT INTO email_logs (user_id, recipient_email, email_type, subject, status, resend_id, metadata)
  VALUES ('${DANI}', 'dani@utsa.edu', 'welcome', 'you''re in', 'delivered', 're_123', '{"to":"dani@utsa.edu"}');
`

let db: PGlite

async function asUser(uid: string | null) {
  await db.exec("RESET ROLE")
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""])
  await db.exec("SET ROLE authenticated")
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(LIVE)
  const sql = readFileSync("supabase/migrations/118_admins_see_masked_emails.sql", "utf8")
  await db.exec(sql)
  await db.exec(sql) // safe to run twice
})

describe("migration 118", () => {
  it("masks addresses in admin_profiles for an admin", async () => {
    await asUser(ADMIN)
    const [dani] = await rows("SELECT * FROM admin_profiles WHERE id = $1", [DANI])
    expect(dani.email).toBe("d•••@utsa.edu")
    expect(dani.parental_email).toBe("m•••@utsa.edu")
    // the other columns are still there
    expect(dani.username).toBe("dani")
    expect(dani.marketing_consent).toBe(false)
    expect(JSON.stringify(await rows("SELECT * FROM admin_profiles"))).not.toContain("dani@utsa.edu")
  })

  it("still shows nothing to a non-admin", async () => {
    await asUser(DANI)
    expect(await rows("SELECT * FROM admin_profiles")).toHaveLength(0)
  })

  it("stops admins reading email_logs directly", async () => {
    await asUser(ADMIN)
    expect(await rows("SELECT * FROM email_logs")).toHaveLength(0)
  })

  it("gives admins a masked email log without raw ids or payloads", async () => {
    await asUser(ADMIN)
    const [log] = await rows("SELECT * FROM admin_email_logs")
    expect(log.recipient_email).toBe("d•••@utsa.edu")
    expect(log.status).toBe("delivered")
    expect(log).not.toHaveProperty("resend_id")
    expect(log).not.toHaveProperty("metadata")
    await asUser(DANI)
    expect(await rows("SELECT * FROM admin_email_logs")).toHaveLength(0)
  })

  it("finds a person by their full address only", async () => {
    await asUser(ADMIN)
    const hit = await rows("SELECT * FROM admin_user_ids_for_email($1) AS id", ["DANI@utsa.edu "])
    expect(hit.map((r) => r.id)).toEqual([DANI])
    expect(await rows("SELECT * FROM admin_user_ids_for_email($1)", ["dani"])).toHaveLength(0)
    expect(await rows("SELECT * FROM admin_user_ids_for_email($1)", ["%@utsa.edu"])).toHaveLength(0)
    await asUser(DANI)
    expect(await rows("SELECT * FROM admin_user_ids_for_email($1)", ["dani@utsa.edu"])).toHaveLength(0)
  })

  it("masks the way the app does", async () => {
    await db.exec("RESET ROLE")
    const [r] = await rows(
      "SELECT mask_email('a@b.co') a, mask_email('x.y+z@mail.utsa.edu') b, mask_email('nope') c, mask_email(null) d",
    )
    expect(r).toEqual({ a: "a•••@b.co", b: "x•••@mail.utsa.edu", c: "•••", d: null })
  })
})
