import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/** Story 116 (migration 149), in a real Postgres: which stops may be suggested, where an added one came from, and the counts. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [ME, PICKS, ADMIN, TESTER] = [1, 2, 3, 4].map(id)
const DEVICE = id(60)

const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS location text, ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS timezone text, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS hidden_from_discover boolean DEFAULT false, ADD COLUMN IF NOT EXISTS is_template boolean DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE activities ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS day text, ADD COLUMN IF NOT EXISTS order_index int,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
CREATE TABLE user_preferences (user_id uuid PRIMARY KEY, discover_view text);
CREATE TABLE plan_starters (name text);
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid,
  via_share_link boolean, created_at timestamptz not null default now(), CONSTRAINT growth_events_event_type_check CHECK (true));
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
`
const listable = /create or replace function public\.discover_title_listable[\s\S]*?\$\$;/.exec(readFileSync("supabase/migrations/127_public_by_default.sql", "utf8"))![0]
const FILES = ["098_home_plans", "123_stop_addresses", "130_private_notes", "132_on_the_plan", "142_group_chat_taps", "145_cohosts", "146_cohost_names", "148_first_screen", "149_suggested_stops"]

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
async function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row)
  await db.query(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row))
  return row.id as string
}
const plan = (over: Record<string, unknown> = {}) =>
  insert("itineraries", { id: id(next++), user_id: PICKS, title: "oaxaca food tour", location: "Oaxaca, Mexico", kind: "trip", is_public: true, show_on_discover: true, start_date: "2027-03-05", end_date: "2027-03-07", timezone: "America/Mexico_City", ...over })
const stop = (planId: string, title: string, over: Record<string, unknown> = {}) => insert("activities", { id: id(next++), itinerary_id: planId, user_id: PICKS, title, order_index: next, ...over })
const suggested = (who: string | null, ...ids: string[]) => as(who, `SELECT * FROM suggested_stops($1)`, [ids])

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'tinerary picks'), ($3, 'boss'), ($4, 'TEST')`, [ME, PICKS, ADMIN, TESTER])
  await db.exec(LIVE + listable)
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

describe("suggested_stops()", () => {
  it("gives the name, the area, the day, its weekday and the time there; never the address, note or date", async () => {
    const p = await plan()
    await stop(p, "Tlacolula Sunday market", { day: "Day 3", location: "910 S Alamo St, Tlacolula, Oaxaca", description: "TEST secret note", start_time: "2027-03-07T16:00:00Z" })
    const rows = await suggested(null, p)
    expect(rows).toEqual([{ plan_id: p, title: "Tlacolula Sunday market", area: "Tlacolula, Oaxaca", day_number: 3, weekday: 0, clock: "10:00" }])
    expect(JSON.stringify(rows)).not.toMatch(/alamo|secret|2027/i)
  })

  it("no date, no weekday; no zone, or a time nobody typed, no time", async () => {
    const p = await plan({ date_tbd: true, timezone: null })
    await stop(p, "Itanoní", { day: "Day 2", start_time: "2027-03-07T16:00:00Z" })
    const q = await plan()
    await stop(q, "Boulenc", { start_time: "2027-03-07T16:00:19.425Z" })
    const z = await plan({ timezone: "not/a zone", kind: "event" })
    await stop(z, "Mezcaloteca", { start_time: "2027-03-07T16:00:00Z" })
    expect(await suggested(ME, p, q, z)).toMatchObject([
      { title: "Itanoní", weekday: null, clock: null },
      { title: "Boulenc", weekday: null, clock: null },
      { title: "Mezcaloteca", weekday: 5, clock: null },
    ])
  })

  it("only plans that are on discover now: private, hidden, off discover, a template and their own answer nothing", async () => {
    for (const over of [{ is_public: false }, { show_on_discover: false }, { hidden_from_discover: true }, { is_template: true }, { user_id: ME }]) {
      const p = await plan(over)
      await stop(p, "Mezcaloteca")
      expect(await suggested(ME, p), JSON.stringify(over)).toEqual([])
    }
    const p = await plan()
    await stop(p, "Mezcaloteca")
    expect(await suggested(ME, p)).toHaveLength(1)
    await db.query(`UPDATE itineraries SET is_public = false WHERE id = $1`, [p])
    expect(await suggested(ME, p)).toEqual([])
  })
})

describe("where an added stop came from", () => {
  const add = async (mine: string, from: string) => {
    const s = id(next++)
    await as(ME, `INSERT INTO activities (id, itinerary_id, user_id, title, suggested_from) VALUES ($1, $2, $3, 'Mezcaloteca', $4)`, [s, mine, ME, from])
    return s
  }
  const sources = async () => (await db.query(`SELECT activity_id, itinerary_id, from_itinerary_id FROM stop_sources`)).rows

  it("is kept where no visitor can read it, and the stop itself doesn't say", async () => {
    const p = await plan()
    const mine = await plan({ user_id: ME })
    const s = await add(mine, p)
    expect(await sources()).toEqual([{ activity_id: s, itinerary_id: mine, from_itinerary_id: p }])
    expect((await db.query(`SELECT suggested_from FROM activities WHERE id = $1`, [s])).rows).toEqual([{ suggested_from: null }])
    for (const who of [null, ME]) await expect(as(who, `SELECT * FROM stop_sources`)).rejects.toThrow(/permission denied/)
  })

  it("a source that went private, is theirs, or isn't there is dropped, and the stop is still saved", async () => {
    const mine = await plan({ user_id: ME })
    for (const from of [await plan({ is_public: false }), await plan({ user_id: ME }), mine, id(999)]) await add(mine, from)
    expect(await sources()).toEqual([])
    expect((await db.query(`SELECT 1 FROM activities`)).rows).toHaveLength(4)
  })

  it("deleting either plan or the stop clears it, and never touches the other plan's stop", async () => {
    const p = await plan()
    const mine = await plan({ user_id: ME })
    await add(mine, p)
    await db.query(`DELETE FROM itineraries WHERE id = $1`, [p])
    expect(await sources()).toEqual([])
    expect((await db.query(`SELECT 1 FROM activities WHERE itinerary_id = $1`, [mine])).rows).toHaveLength(1)
  })
})

describe("the weekly figures", () => {
  const log = (who: string | null, event: string | null, from: string | null = null, device: string | null = null) => as(who, `SELECT log_suggested_stops($1, $2, $3)`, [event, from, device])
  const counts = async (everyone = false) => {
    const rows = await as<{ metric: string; value: number }>(ADMIN, `SELECT * FROM admin_metrics('-infinity', 'infinity', $1)`, [everyone])
    return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]))
  }

  it("counts shown once per half hour, every add, and plans saved with one; test accounts apart", async () => {
    const p = await plan()
    await log(ME, "shown")
    await log(ME, "shown")
    await log(null, "shown", null, DEVICE)
    await log(TESTER, "shown")
    await log(ME, "added", p)
    await log(ME, "added", p)
    const mine = await plan({ user_id: ME })
    for (const title of ["a", "b"]) await as(ME, `INSERT INTO activities (id, itinerary_id, user_id, title, suggested_from) VALUES ($1, $2, $3, $4, $5)`, [id(next++), mine, ME, title, p])
    expect(await counts()).toMatchObject({ suggestions_shown: 2, suggestions_added: 2, plans_with_suggestion: 1, opens_plan: 0, group_chat_home: 0, discover_visits: 0 })
    expect(await counts(true)).toMatchObject({ suggestions_shown: 3 })
  })

  it("ignores anything else, and a plan that isn't on discover", async () => {
    await log(ME, "tapped")
    await log(ME, null)
    await log(null, "shown")
    await log(ME, "added", await plan({ is_public: false }))
    expect((await db.query(`SELECT 1 FROM growth_events`)).rows).toHaveLength(0)
    await expect(as(ME, `SELECT * FROM suggested_stop_metrics('-infinity', 'infinity')`)).rejects.toThrow(/permission denied/)
  })
})
