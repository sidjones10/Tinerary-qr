/**
 * Story 68b: discover's "plans" and "photos" views are measured in
 * discover_events and reported by admin_metrics(). Runs migrations 119, 128
 * and 129 in a real Postgres (PGlite).
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import { metricMap, type MetricRow } from "@/lib/admin-metrics"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (
  id uuid PRIMARY KEY, name text, username text, email text,
  is_admin boolean DEFAULT false, role text DEFAULT 'user', created_at timestamptz DEFAULT now()
);
CREATE FUNCTION is_admin(user_uuid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = user_uuid AND (is_admin OR role = 'admin')) $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, slug text, is_public boolean DEFAULT false,
  show_on_discover boolean DEFAULT false, hidden_from_discover boolean DEFAULT false,
  stolen_from_id uuid, created_at timestamptz DEFAULT now()
);
CREATE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE growth_events (
  id bigint generated always as identity primary key, event_type text not null,
  itinerary_id uuid, user_id uuid, visitor_id uuid, created_at timestamptz not null default now()
);
CREATE TABLE admin_audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, action text, target_id text, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE email_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, bounced_at timestamptz);
CREATE TABLE user_preferences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL, updated_at timestamptz);
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const ADMIN = id(1)
const MAYA = id(2)
const JO = id(3)
const DEVICE_A = id(50)
const DEVICE_B = id(51)
const PUBLIC_PLAN = id(200)
const PRIVATE_PLAN = id(201)

let db: PGlite

const as = (user: string | null) => db.query(`SELECT set_config('test.uid', $1, false)`, [user ?? ""])
const log = (type: string, trip: string | null, visitor: string | null, view: string | null) =>
  db.query(`SELECT log_discover_event($1, $2, $3, null, $4)`, [type, trip, visitor, view])

async function metrics(include = false) {
  await as(ADMIN)
  const rows = (await db.query<MetricRow>(`SELECT * FROM admin_metrics('-infinity', 'infinity', $1)`, [include])).rows
  return metricMap(rows)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.query(
    `INSERT INTO profiles (id, name, username, email, is_admin, role) VALUES
     ($1, 'sid', 'sid', 'sid@example.com', true, 'admin'),
     ($2, 'maya', 'maya', 'maya@example.com', false, 'user'),
     ($3, 'jo', 'jo', 'jo@example.com', false, 'user')`,
    [ADMIN, MAYA, JO],
  )
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover) VALUES ($1, $2, 'amsterdam', true, true)`, [PUBLIC_PLAN, MAYA])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover) VALUES ($1, $2, 'private', false, false)`, [PRIVATE_PLAN, MAYA])
  await db.exec(readFileSync("supabase/migrations/119_admin_numbers.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/128_discover_events.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/129_discover_views.sql", "utf8"))

  // Signed out, device A: sees the plan in plans view twice (one counts), opens it, switches to photos and back.
  await as(null)
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "plans")
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "plans")
  await log("card_opened", PUBLIC_PLAN, DEVICE_A, "plans")
  await log("view_switched", null, DEVICE_A, "photos")
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "photos")
  await log("view_switched", null, DEVICE_A, "plans")
  // Device B: switches once, to photos.
  await log("view_switched", null, DEVICE_B, "photos")
  // Not counted: a private plan, no view, an unknown type.
  await log("card_seen", PRIVATE_PLAN, DEVICE_B, "photos")
  await log("card_seen", PUBLIC_PLAN, DEVICE_B, null)
  await log("card_liked", PUBLIC_PLAN, DEVICE_B, "photos")
  // Jo, signed in, saves in photos and steals in photos (the copy exists).
  await as(JO)
  await log("card_saved", PUBLIC_PLAN, null, "photos")
  await db.query(`INSERT INTO itineraries (id, user_id, title, stolen_from_id) VALUES ($1, $2, 'jo copy', $3)`, [id(400), JO, PUBLIC_PLAN])
  await log("discover_steal", PUBLIC_PLAN, null, "photos")
  // Staff: left out unless asked.
  await as(ADMIN)
  await log("card_seen", PUBLIC_PLAN, null, "photos")
})

describe("discover views in admin_metrics()", () => {
  it("counts cards seen, opens, saves and steals per view", async () => {
    const m = await metrics()
    expect(m.discover_seen_plans).toBe(1)
    expect(m.discover_seen_photos).toBe(1)
    expect(m.discover_opened_plans).toBe(1)
    expect(m.discover_opened_photos).toBe(0)
    expect(m.discover_saved_photos).toBe(1)
    expect(m.discover_stolen_photos).toBe(1)
    expect(m.discover_stolen_plans).toBe(0)
  })

  it("counts people who switched view, and those who switched back", async () => {
    const m = await metrics()
    expect(m.discover_view_switchers).toBe(2)
    expect(m.discover_view_switched_back).toBe(1)
  })

  it("leaves staff out unless asked", async () => {
    expect((await metrics(true)).discover_seen_photos).toBe(2)
  })

  it("keeps story 67's events working", async () => {
    await as(null)
    await db.query(`SELECT log_discover_event('place_mode_entered', $1, $2, 'amsterdam', 'photos')`, [PUBLIC_PLAN, DEVICE_A])
    const rows = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM discover_events WHERE event_type = 'place_mode_entered' AND view = 'photos'`)).rows
    expect(rows[0].n).toBe(1)
  })

  it("the per-view figures can't be read directly, even when the database grants new functions to everyone", async () => {
    // Supabase's default: execute on new functions goes to anon and authenticated.
    await db.exec(`GRANT EXECUTE ON FUNCTION discover_view_metrics(timestamptz, timestamptz, boolean) TO anon, authenticated`)
    await db.exec(readFileSync("supabase/migrations/129_discover_views.sql", "utf8"))
    for (const role of ["anon", "authenticated"]) {
      const rows = (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, 'discover_view_metrics(timestamptz, timestamptz, boolean)', 'execute') AS ok`, [role])).rows
      expect(rows[0].ok).toBe(false)
    }
  })

  it("only admins can read the figures", async () => {
    await as(MAYA)
    await expect(db.query(`SELECT * FROM admin_metrics('-infinity', 'infinity', false)`)).rejects.toThrow(/admins only/)
  })
})

describe("the account setting", () => {
  it("takes plans or photos, nothing else", async () => {
    await db.query(`INSERT INTO user_preferences (user_id, discover_view) VALUES ($1, 'photos')`, [JO])
    await db.query(`UPDATE user_preferences SET discover_view = 'plans' WHERE user_id = $1`, [JO])
    await expect(db.query(`UPDATE user_preferences SET discover_view = 'grid' WHERE user_id = $1`, [JO])).rejects.toThrow()
  })
})
