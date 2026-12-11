/**
 * Story 50: migration 121 run against a real Postgres (PGlite).
 * The backfill applies the same bounce rules as lib/email-suppression.ts,
 * adding an address switches marketing off, and only the service role sees
 * full addresses.
 */
import { describe, it, expect, beforeAll } from "vitest"
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { classifyBounce } from "@/lib/email-suppression"

const ADMIN = "00000000-0000-0000-0000-00000000000a"
const DANI = "00000000-0000-0000-0000-00000000000d"
const BEN = "00000000-0000-0000-0000-00000000000b"
const CAT = "00000000-0000-0000-0000-00000000000c"

const maskEmail = (readFileSync("supabase/migrations/118_admins_see_masked_emails.sql", "utf8").match(
  /CREATE OR REPLACE FUNCTION public\.mask_email[\s\S]*?\$\$;/,
) ?? [""])[0]

// Bounce payloads as the webhook stores them (JSON.stringify(data)).
const DNS = { bounce: { type: "Transient", subType: "General", diagnosticCode: ["smtp; 550 4.4.7 Message expired <421 4.4.0 Unable to lookup DNS for tinerary.invalid>"] } }
const PERMANENT = { bounce: { type: "Permanent", subType: "General", diagnosticCode: ["550 5.1.1 mailbox unavailable"] } }
const FULL = { bounce: { type: "Transient", subType: "MailboxFull", diagnosticCode: ["452 4.2.2 mailbox full"] } }

const LIVE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE TABLE profiles (
  id uuid PRIMARY KEY, email text, is_admin boolean DEFAULT false, role text DEFAULT 'user',
  marketing_consent boolean DEFAULT false
);
CREATE FUNCTION is_admin(user_uuid uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN RETURN EXISTS (SELECT 1 FROM profiles WHERE id = user_uuid AND (is_admin = true OR role = 'admin')); END; $$;
${maskEmail}
CREATE TABLE email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, recipient_email text, email_type text,
  subject text, status text, error_message text, resend_id text,
  bounced_at timestamptz, complained_at timestamptz, created_at timestamptz DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON profiles TO authenticated;

INSERT INTO profiles (id, email, is_admin, marketing_consent) VALUES
  ('${ADMIN}', 'sid@tinerary.com', true, true),
  ('${DANI}', 'Dani@utsa.edu', false, true),
  ('${BEN}', 'ben@utsa.edu', false, true),
  ('${CAT}', 'cat@utsa.edu', false, true);

INSERT INTO email_logs (recipient_email, email_type, subject, status, error_message, bounced_at, complained_at) VALUES
  -- hard: domain doesn't exist, though resend says transient; status later overwritten
  ('dani@utsa.edu', 'new_like', 's', 'delivered', '${JSON.stringify(DNS)}', now(), null),
  -- hard: permanent
  ('perm@x.com', 'welcome', 's', 'bounced', '${JSON.stringify(PERMANENT)}', now(), null),
  -- soft, once: not suppressed
  ('ben@utsa.edu', 'welcome', 's', 'bounced', '${JSON.stringify(FULL)}', now(), null),
  -- soft, three times: suppressed
  ('soft@x.com', 'a', 's', 'bounced', '${JSON.stringify(FULL)}', now(), null),
  ('soft@x.com', 'b', 's', 'bounced', '${JSON.stringify(FULL)}', now(), null),
  ('Soft@x.com ', 'c', 's', 'bounced', '${JSON.stringify(FULL)}', now(), null),
  -- complaint
  ('cat@utsa.edu', 'whats_new', 's', 'complained', null, null, now()),
  -- fine
  ('sid@tinerary.com', 'welcome', 's', 'delivered', null, null, null);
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
  const sql = readFileSync("supabase/migrations/121_email_suppressions.sql", "utf8")
  await db.exec(sql)
  await db.exec(sql) // safe to run twice
})

describe("migration 121", () => {
  it("backfills hard bounces, complaints and 3 soft bounces; not one soft bounce", async () => {
    await db.exec("RESET ROLE")
    const list = await rows("SELECT email, reason FROM email_suppressions ORDER BY email")
    expect(list).toEqual([
      { email: "cat@utsa.edu", reason: "complaint" },
      { email: "dani@utsa.edu", reason: "hard_bounce" },
      { email: "perm@x.com", reason: "hard_bounce" },
      { email: "soft@x.com", reason: "repeated_bounce" },
    ])
  })

  it("agrees with the webhook's rules", () => {
    expect(classifyBounce(DNS.bounce)).toBe("hard")
    expect(classifyBounce(PERMANENT.bounce)).toBe("hard")
    expect(classifyBounce(FULL.bounce)).toBe("soft")
  })

  it("switches marketing off for suppressed people, and only them", async () => {
    await db.exec("RESET ROLE")
    const consent = Object.fromEntries(
      (await rows("SELECT id, marketing_consent FROM profiles")).map((r) => [r.id, r.marketing_consent]),
    )
    expect(consent).toEqual({ [ADMIN]: true, [DANI]: false, [BEN]: true, [CAT]: false })
  })

  it("switches marketing off when the webhook adds someone later", async () => {
    await db.exec("RESET ROLE")
    await db.exec("INSERT INTO email_suppressions (email, reason) VALUES ('ben@utsa.edu', 'complaint')")
    const [ben] = await rows("SELECT marketing_consent FROM profiles WHERE id = $1", [BEN])
    expect(ben.marketing_consent).toBe(false)
  })

  it("refuses an address that isn't normalized", async () => {
    await db.exec("RESET ROLE")
    await expect(db.exec("INSERT INTO email_suppressions (email, reason) VALUES ('Big@x.com', 'complaint')")).rejects.toThrow()
  })

  it("is out of reach of signed-in users; admins see it masked", async () => {
    await asUser(DANI)
    await expect(rows("SELECT * FROM email_suppressions")).rejects.toThrow()
    expect(await rows("SELECT * FROM admin_email_suppressions")).toHaveLength(0)
    await asUser(ADMIN)
    await expect(rows("SELECT * FROM email_suppressions")).rejects.toThrow()
    const seen = await rows("SELECT * FROM admin_email_suppressions ORDER BY email")
    expect(seen.map((r) => r.email)).toContain("d•••@utsa.edu")
    expect(JSON.stringify(seen)).not.toContain("dani@utsa.edu")
    expect(seen[0]).not.toHaveProperty("email_log_id")
  })
})
