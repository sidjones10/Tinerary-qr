import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/**
 * Story 118, part 2 (migration 146), on the real functions: who added and who
 * changed a stop, the plans a co-host sees as theirs to help with, and the
 * two weekly counts.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [OWNER, MAYA, JORDAN, STRANGER, ADMIN, NEWBIE] = [1, 2, 3, 4, 5, 6].map(id)
const [PLAN, COPY] = [id(100), id(101)]
const [HOUSE, TACOS] = [id(200), id(300)]
const SHARE = "3f0c9a1b2c3d4e5f60718293a4b5c6d7"
const [DEVICE, NEW_DEVICE] = [id(60), id(61)]

const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS location text, ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE activities ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS day text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
CREATE POLICY "Cohosts can view activities" ON activities FOR SELECT USING (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can insert activities" ON activities FOR INSERT WITH CHECK (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can update activities" ON activities FOR UPDATE USING (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid,
  via_share_link boolean, created_at timestamptz not null default now(), CONSTRAINT growth_events_event_type_check CHECK (true));
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
`
const FILES = ["098_home_plans", "123_stop_addresses", "130_private_notes", "132_on_the_plan", "142_group_chat_taps", "145_cohosts", "146_cohost_names"]

let db: PGlite

async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
const value = async <T>(who: string | null, sql: string, params: unknown[] = []) => (await as<{ v: T }>(who, `SELECT ${sql} AS v`, params))[0].v

type Credit = { activity_id: string; added_by: string | null; edited_by: string | null }
const credits = (who: string | null, device: string | null = null, share: string | null = null, plan = PLAN) =>
  as<Credit>(who, `SELECT * FROM plan_stop_credits($1, $2, $3) ORDER BY activity_id`, [plan, device, share])
type Home = { id: string; is_owner: boolean; cohost: boolean; my_answer: string | null; going_count: number; going_names: string[] }
const home = (who: string) => as<Home>(who, `SELECT * FROM home_plans()`)
async function metrics(from = "-infinity", to = "infinity") {
  const rows = await as<{ metric: string; value: number }>(ADMIN, `SELECT * FROM admin_metrics($1, $2)`, [from, to])
  return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]))
}
const byEmail = async () => {
  await value(OWNER, "cohost_invite($1, 'new@x.test')", [PLAN])
  expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(1)
}

beforeEach(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'Maya Reyes'), ($3, 'jordan'), ($4, 'rando'), ($5, 'boss'), ($6, 'new')`, [OWNER, MAYA, JORDAN, STRANGER, ADMIN, NEWBIE])
  await db.exec(LIVE)
  await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, 'new@x.test', now())`, [NEWBIE])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'TEST lake weekend', true), ($3, $4, 'TEST my copy', true)`, [PLAN, OWNER, COPY, STRANGER])
  await db.query(`INSERT INTO trip_addresses VALUES ($1, $2, 'share')`, [SHARE, PLAN])
  await db.query(`INSERT INTO activities (id, itinerary_id, user_id, title, order_index) VALUES ($1, $2, $3, 'the house', 0)`, [HOUSE, PLAN, OWNER])
  for (const file of FILES) {
    const path = `supabase/migrations/${file}.sql`
    if (existsSync(path)) await db.exec(readFileSync(path, "utf8"))
  }
  for (const who of [MAYA, JORDAN]) await as(who, `SELECT rsvp_to_event($1, 'accepted', NULL, 1, $2)`, [PLAN, SHARE])
  await as(null, `SELECT * FROM guest_rsvp_respond($1, $2, 'priya', 'going', $3)`, [PLAN, DEVICE, SHARE])
  await value(OWNER, "cohost_add($1, $2)", [PLAN, MAYA])
  await as(MAYA, `INSERT INTO activities (id, itinerary_id, user_id, title, order_index) VALUES ($1, $2, $3, 'tacos', 1)`, [TACOS, PLAN, MAYA])
})

describe("added by, edited by", () => {
  it("the people on the plan see who added a stop, when it wasn't the owner", async () => {
    const expected = [{ activity_id: TACOS, added_by: "Maya", edited_by: null }]
    for (const who of [OWNER, MAYA, JORDAN]) expect(await credits(who)).toEqual(expected)
    // A guest with just a first name, once they've answered.
    expect(await credits(null, DEVICE, SHARE)).toEqual(expected)
  })

  it("the public view never does: not a stranger, not signed out, not with the link before answering", async () => {
    expect(await credits(STRANGER)).toEqual([])
    expect(await credits(null)).toEqual([])
    expect(await credits(null, NEW_DEVICE, SHARE)).toEqual([])
  })

  it("only the owner sees who changed one", async () => {
    await value(OWNER, "cohost_add($1, $2)", [PLAN, JORDAN])
    await as(JORDAN, `UPDATE activities SET title = 'tacos al pastor' WHERE id = $1`, [TACOS])
    await as(MAYA, `UPDATE activities SET title = 'the lake house' WHERE id = $1`, [HOUSE])
    expect(await credits(OWNER)).toEqual([
      { activity_id: HOUSE, added_by: null, edited_by: "Maya" },
      { activity_id: TACOS, added_by: "Maya", edited_by: "jordan" },
    ])
    expect(await credits(JORDAN)).toEqual([{ activity_id: TACOS, added_by: "Maya", edited_by: null }])
  })

  it("says nothing about the owner's own changes, or someone changing the stop they added", async () => {
    await as(MAYA, `UPDATE activities SET title = 'tacos al pastor' WHERE id = $1`, [TACOS])
    expect(await credits(OWNER)).toEqual([{ activity_id: TACOS, added_by: "Maya", edited_by: null }])
    await as(OWNER, `UPDATE activities SET title = 'tacos, 8pm' WHERE id = $1`, [TACOS])
    await as(OWNER, `UPDATE activities SET title = 'our house' WHERE id = $1`, [HOUSE])
    expect(await credits(OWNER)).toEqual([{ activity_id: TACOS, added_by: "Maya", edited_by: null }])
  })

  it("stays after the co-host is removed, and a copy carries no names", async () => {
    await value(OWNER, "cohost_remove($1, $2)", [PLAN, MAYA])
    expect(await credits(OWNER)).toEqual([{ activity_id: TACOS, added_by: "Maya", edited_by: null }])
    await as(STRANGER, `INSERT INTO activities (id, itinerary_id, user_id, title) SELECT $1, $2, $3, title FROM activities WHERE id = $4`, [id(301), COPY, STRANGER, TACOS])
    expect(await credits(STRANGER, null, null, COPY)).toEqual([])
  })
})

describe("the co-host's own list", () => {
  it("marks a plan they co-host, keeping their answer", async () => {
    expect(await home(MAYA)).toMatchObject([{ id: PLAN, is_owner: false, cohost: true, my_answer: "going" }])
    expect(await home(JORDAN)).toMatchObject([{ id: PLAN, cohost: false, my_answer: "going" }])
    expect(await home(OWNER)).toMatchObject([{ id: PLAN, is_owner: true, cohost: false }])
    await value(OWNER, "cohost_remove($1, $2)", [PLAN, MAYA])
    expect(await home(MAYA)).toMatchObject([{ id: PLAN, cohost: false, my_answer: "going" }])
  })

  it("someone picked by email hasn't said they're in, and isn't counted as in", async () => {
    await byEmail()
    expect(await home(NEWBIE)).toMatchObject([{ id: PLAN, cohost: true, my_answer: null, going_count: 3 }])
    const [mine] = await home(OWNER)
    expect(mine.going_count).toBe(3)
    expect(mine.going_names).not.toContain("new")
  })

  it("is still closed to someone signed out", async () => {
    await expect(as(null, `SELECT * FROM home_plans()`)).rejects.toThrow(/permission denied/)
  })
})

describe("the weekly counts", () => {
  it("plans with a co-host, and stops co-hosts added", async () => {
    expect(await metrics()).toMatchObject({ plans_with_cohost: 1, cohost_stops: 1, plans_total: 2, discover_visits: 0 })
    await value(OWNER, "cohost_add($1, $2)", [PLAN, JORDAN])
    await as(OWNER, `INSERT INTO activities (id, itinerary_id, user_id, title) VALUES ($1, $2, $3, 'by the owner')`, [id(302), PLAN, OWNER])
    expect(await metrics()).toMatchObject({ plans_with_cohost: 1, cohost_stops: 1 })
  })

  it("a week before they were picked counts neither", async () => {
    const before = new Date(Date.now() - 60_000).toISOString()
    expect(await metrics("-infinity", before)).toMatchObject({ plans_with_cohost: 0, cohost_stops: 0 })
  })

  it("stops counting a plan whose co-host was removed; their stops still count", async () => {
    await value(OWNER, "cohost_remove($1, $2)", [PLAN, MAYA])
    expect(await metrics()).toMatchObject({ plans_with_cohost: 0, cohost_stops: 1 })
  })
})
