/**
 * Story 101: discover's "standard" and "full" (full screen) views are
 * measured in discover_events with a visit id and reported by
 * admin_metrics(): visits, visits that enter full screen, and plans seen,
 * saves and steals per view. Runs migrations 119, 128, 129 and 134 in a real
 * Postgres (PGlite).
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

const VISIT_1 = id(60)
const VISIT_2 = id(61)
const VISIT_3 = id(62)

let db: PGlite

const as = (user: string | null) => db.query(`SELECT set_config('test.uid', $1, false)`, [user ?? ""])
const log = (type: string, trip: string | null, visitor: string | null, view: string | null, visit: string | null) =>
  db.query(`SELECT log_discover_event($1, $2, $3, null, $4, $5)`, [type, trip, visitor, view, visit])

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
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover) VALUES ($1, $2, 'lisbon', true, true)`, [id(202), MAYA])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover) VALUES ($1, $2, 'private', false, false)`, [PRIVATE_PLAN, MAYA])
  await db.exec(readFileSync("supabase/migrations/119_admin_numbers.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/128_discover_events.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/129_discover_views.sql", "utf8"))
  // A 68b row from before: kept, not reported.
  await db.query(`INSERT INTO discover_events (event_type, itinerary_id, visitor_id, view) VALUES ('card_seen', $1, $2, 'photos')`, [PUBLIC_PLAN, DEVICE_A])
  await db.exec(readFileSync("supabase/migrations/134_discover_full_screen.sql", "utf8"))

  // Visit 1, signed out on device A: opens standard, sees one plan (twice, one counts),
  // enters full screen, sees two plans there.
  await as(null)
  await log("visit_started", null, DEVICE_A, "standard", VISIT_1)
  await log("visit_started", null, DEVICE_A, "standard", VISIT_1)
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "standard", VISIT_1)
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "standard", VISIT_1)
  await log("full_screen_entered", null, DEVICE_A, "full", VISIT_1)
  await log("full_screen_entered", null, DEVICE_A, "full", VISIT_1)
  await log("card_seen", PUBLIC_PLAN, DEVICE_A, "full", VISIT_1)
  await log("card_seen", id(202), DEVICE_A, "full", VISIT_1)
  // Visit 2, device B: standard only, opens a plan.
  await log("visit_started", null, DEVICE_B, "standard", VISIT_2)
  await log("card_seen", PUBLIC_PLAN, DEVICE_B, "standard", VISIT_2)
  await log("card_opened", PUBLIC_PLAN, DEVICE_B, "standard", VISIT_2)
  // Not counted: a private plan, no view, an old view name, an unknown type, a visit with no id.
  await log("card_seen", PRIVATE_PLAN, DEVICE_B, "full", VISIT_2)
  await log("card_seen", id(202), DEVICE_B, null, VISIT_2)
  await log("card_seen", id(202), DEVICE_B, "photos", VISIT_2)
  await log("card_liked", PUBLIC_PLAN, DEVICE_B, "full", VISIT_2)
  await log("visit_started", null, DEVICE_B, "standard", null)
  // Visit 3, Jo signed in: arrives in full screen (her last choice), saves and steals there.
  await as(JO)
  await log("visit_started", null, null, "full", VISIT_3)
  await log("full_screen_entered", null, null, "full", VISIT_3)
  await log("card_seen", PUBLIC_PLAN, null, "full", VISIT_3)
  await log("card_saved", PUBLIC_PLAN, null, "full", VISIT_3)
  await db.query(`INSERT INTO itineraries (id, user_id, title, stolen_from_id) VALUES ($1, $2, 'jo copy', $3)`, [id(400), JO, PUBLIC_PLAN])
  await log("discover_steal", PUBLIC_PLAN, null, "full", VISIT_3)
  // Staff: left out unless asked.
  await as(ADMIN)
  await log("card_seen", PUBLIC_PLAN, null, "full", id(63))
})

describe("discover views in admin_metrics()", () => {
  it("counts visits, and visits that entered full screen", async () => {
    const m = await metrics()
    expect(m.discover_visits).toBe(3)
    expect(m.discover_visits_entered_full).toBe(2)
  })

  it("counts visits, plans seen, opens, saves and steals per view", async () => {
    const m = await metrics()
    expect(m.discover_visits_standard).toBe(2)
    expect(m.discover_visits_full).toBe(2)
    expect(m.discover_seen_standard).toBe(2)
    expect(m.discover_seen_full).toBe(3)
    expect(m.discover_opened_standard).toBe(1)
    expect(m.discover_saved_full).toBe(1)
    expect(m.discover_stolen_full).toBe(1)
    expect(m.discover_stolen_standard).toBe(0)
  })

  it("leaves staff out unless asked", async () => {
    expect((await metrics(true)).discover_seen_full).toBe(4)
  })

  it("keeps story 67's place events working, with the old five arguments", async () => {
    await as(null)
    await db.query(`SELECT log_discover_event('place_mode_entered', $1, $2, 'amsterdam', 'full')`, [PUBLIC_PLAN, DEVICE_A])
    const rows = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM discover_events WHERE event_type = 'place_mode_entered' AND view = 'full'`)).rows
    expect(rows[0].n).toBe(1)
  })

  it("keeps the old 68b rows", async () => {
    const rows = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM discover_events WHERE view = 'photos'`)).rows
    expect(rows[0].n).toBe(1)
  })

  it("the per-view figures can't be read directly, even when the database grants new functions to everyone", async () => {
    await db.exec(`GRANT EXECUTE ON FUNCTION discover_view_metrics(timestamptz, timestamptz, boolean) TO anon, authenticated`)
    await db.exec(readFileSync("supabase/migrations/134_discover_full_screen.sql", "utf8"))
    for (const role of ["anon", "authenticated"]) {
      const rows = (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, 'discover_view_metrics(timestamptz, timestamptz, boolean)', 'execute') AS ok`, [role])).rows
      expect(rows[0].ok).toBe(false)
    }
  })

  it("anyone can log", async () => {
    for (const role of ["anon", "authenticated"]) {
      const rows = (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, 'log_discover_event(text, uuid, uuid, text, text, uuid)', 'execute') AS ok`, [role])).rows
      expect(rows[0].ok).toBe(true)
    }
  })

  it("only admins can read the figures", async () => {
    await as(MAYA)
    await expect(db.query(`SELECT * FROM admin_metrics('-infinity', 'infinity', false)`)).rejects.toThrow(/admins only/)
  })
})

describe("the account setting", () => {
  it("takes standard or full (and the old values), nothing else", async () => {
    await db.query(`INSERT INTO user_preferences (user_id, discover_view) VALUES ($1, 'full')`, [JO])
    await db.query(`UPDATE user_preferences SET discover_view = 'standard' WHERE user_id = $1`, [JO])
    await db.query(`UPDATE user_preferences SET discover_view = 'photos' WHERE user_id = $1`, [JO])
    await expect(db.query(`UPDATE user_preferences SET discover_view = 'grid' WHERE user_id = $1`, [JO])).rejects.toThrow()
  })
})
