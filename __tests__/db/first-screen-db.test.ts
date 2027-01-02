import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/** Story 119 (migrations 148 and 152), in a real Postgres: which plan the app opens on, the setting, and opens by first screen. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [ME, FRIEND, ADMIN] = [1, 2, 3].map(id)
const SHARE = "3f0c9a1b2c3d4e5f60718293a4b5c6d7"
const DEVICE = id(60)
const TODAY = "2027-01-10"

const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS location text, ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE activities ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS day text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
CREATE TABLE user_preferences (user_id uuid PRIMARY KEY, discover_view text);
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid,
  via_share_link boolean, created_at timestamptz not null default now(), CONSTRAINT growth_events_event_type_check CHECK (true));
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${FRIEND}'::uuid $$;
CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
`
const FILES = ["098_home_plans", "123_stop_addresses", "130_private_notes", "132_on_the_plan", "142_group_chat_taps", "145_cohosts", "146_cohost_names", "148_first_screen", "152_open_on_next"]

let base: PGlite
let db: PGlite
let next = 100

async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
type Opening = { open_on: string | null; plan_id: string | null; plan_slug: string | null; event_places: string[]; trip_places: string[] }
const opening = async (who = ME) => (await as<Opening>(who, `SELECT * FROM my_opening($1)`, [TODAY]))[0]

async function plan(over: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = { id: id(next++), user_id: ME, title: "TEST plan", show_on_discover: false, ...over }
  const keys = Object.keys(row)
  await db.query(`INSERT INTO itineraries (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row))
  return row.id as string
}
async function answer(planId: string, status: string) {
  await db.query(`INSERT INTO trip_addresses VALUES ($1, $2, 'share')`, [SHARE, planId])
  await as(ME, `SELECT rsvp_to_event($1, $2, NULL, 1, $3)`, [planId, status, SHARE])
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'Maya'), ($3, 'boss')`, [ME, FRIEND, ADMIN])
  await db.exec(LIVE)
  for (const file of FILES) {
    const path = `supabase/migrations/${file}.sql`
    if (existsSync(path)) await db.exec(readFileSync(path, "utf8"))
  }
  base = db
}, 30_000)
beforeEach(async () => {
  next = 100
  db = (await base.clone()) as PGlite
})
afterEach(() => db.close())

describe("my_opening()", () => {
  it("no plans: one row, with nothing in it", async () => {
    expect(await opening()).toEqual({ open_on: null, plan_id: null, plan_slug: null, event_places: [], trip_places: [] })
  })

  it("the soonest plan with a date today or later, one under way included; never one that is over", async () => {
    await plan({ start_date: "2027-01-02", end_date: "2027-01-09" })
    expect((await opening()).plan_id).toBeNull()
    const later = await plan({ start_date: "2027-03-01", end_date: "2027-03-02" })
    expect((await opening()).plan_id).toBe(later)
    const week = await plan({ start_date: "2027-01-17", slug: "test-week" })
    expect(await opening()).toMatchObject({ plan_id: week, plan_slug: "test-week" })
    const now = await plan({ start_date: "2027-01-08", end_date: "2027-01-10" })
    expect((await opening()).plan_id).toBe(now)
  })

  it("a plan with no date counts for 14 days after it was last edited, and never beats a dated one", async () => {
    const old = await plan({ date_tbd: true, updated_at: new Date(Date.now() - 15 * 86_400_000) })
    expect((await opening()).plan_id).toBeNull()
    // Changing a stop is editing it.
    await db.query(`INSERT INTO activities (itinerary_id, user_id, title, order_index, updated_at) VALUES ($1, $2, 'tacos', 0, now())`, [old, ME])
    expect((await opening()).plan_id).toBe(old)
    const dated = await plan({ start_date: "2027-06-01" })
    expect((await opening()).plan_id).toBe(dated)
  })

  it("someone else's plan counts once they're in or maybe, or co-host it; not on can't", async () => {
    const theirs = await plan({ user_id: FRIEND, start_date: "2027-01-20" })
    expect((await opening()).plan_id).toBeNull()
    await answer(theirs, "tentative")
    expect((await opening()).plan_id).toBe(theirs)
    await as(ME, `SELECT rsvp_to_event($1, 'declined', NULL, 1, $2)`, [theirs, SHARE])
    expect((await opening()).plan_id).toBeNull()
    await as(ME, `SELECT rsvp_to_event($1, 'accepted', NULL, 1, $2)`, [theirs, SHARE])
    await as(FRIEND, `SELECT cohost_add($1, $2)`, [theirs, ME])
    expect((await opening()).plan_id).toBe(theirs)
  })

  it("places come from plans made or answered, events apart from trips, newest first", async () => {
    await plan({ kind: "event", location: "San Antonio, TX", created_at: "2026-01-01" })
    await plan({ kind: "event", location: "Austin, TX", created_at: "2026-02-01" })
    await plan({ kind: "trip", location: "Oaxaca, Mexico" })
    await plan({ kind: "trip", location: "  " })
    await plan({ user_id: FRIEND, kind: "event", location: "Dallas, TX" })
    expect(await opening()).toMatchObject({ event_places: ["Austin, TX", "San Antonio, TX"], trip_places: ["Oaxaca, Mexico"] })
  })

  it("carries the setting, which takes only its three values, and is closed when signed out", async () => {
    await db.query(`INSERT INTO user_preferences (user_id, open_on) VALUES ($1, 'discover')`, [ME])
    expect((await opening()).open_on).toBe("discover")
    await db.query(`UPDATE user_preferences SET open_on = 'plans'`)
    await db.query(`UPDATE user_preferences SET open_on = 'next'`)
    expect((await opening()).open_on).toBe("next")
    await db.query(`UPDATE user_preferences SET open_on = null`)
    await expect(db.query(`UPDATE user_preferences SET open_on = 'explore'`)).rejects.toThrow()
    await expect(as(null, `SELECT * FROM my_opening($1)`, [TODAY])).rejects.toThrow(/permission denied/)
  })
})

describe("opens by first screen", () => {
  const log = (who: string | null, screen: string | null, device: string | null = null) => as(who, `SELECT log_app_open($1, $2)`, [screen, device])
  const counts = async (everyone = false) => {
    const rows = await as<{ metric: string; value: number }>(ADMIN, `SELECT * FROM admin_metrics('-infinity', 'infinity', $1) WHERE metric LIKE 'opens_%'`, [everyone])
    return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]))
  }

  it("counts each screen, one per person per half hour, and leaves test accounts out", async () => {
    await log(null, "homepage", DEVICE)
    await log(null, "homepage", DEVICE)
    await log(ME, "discover")
    await log(ME, "plan")
    await log(FRIEND, "my plans")
    expect(await counts()).toEqual({ opens_homepage: 1, opens_discover: 1, opens_plan: 0, opens_my_plans: 0 })
    expect(await counts(true)).toMatchObject({ opens_my_plans: 1 })
    await db.exec(`UPDATE growth_events SET created_at = now() - interval '31 minutes'`)
    await log(ME, "plan")
    expect(await counts()).toMatchObject({ opens_plan: 1 })
  })

  it("ignores a screen it doesn't know, nobody at all, and a signed-out person anywhere but the homepage", async () => {
    await log(ME, "explore")
    await log(ME, null)
    await log(ME, "homepage")
    await log(null, "homepage")
    await log(null, "discover", DEVICE)
    expect((await db.query(`SELECT 1 FROM growth_events`)).rows).toHaveLength(0)
  })

  it("keeps the other events and figures", async () => {
    await db.query(`INSERT INTO growth_events (event_type, surface, user_id) VALUES ('group_chat_tapped', 'home', $1)`, [ME])
    await expect(db.query(`INSERT INTO growth_events (event_type) VALUES ('nope')`)).rejects.toThrow()
    const rows = await as<{ metric: string; value: number }>(ADMIN, `SELECT * FROM admin_metrics('-infinity', 'infinity')`)
    const all = Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]))
    expect(all).toMatchObject({ group_chat_home: 1, plans_with_cohost: 0, discover_visits: 0 })
  })
})
