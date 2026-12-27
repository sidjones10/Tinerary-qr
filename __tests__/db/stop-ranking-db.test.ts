import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest"
import { stopKey } from "@/lib/stop-suggestions"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/** Story 116, part 2 (migration 150), in a real Postgres: what moves a suggested stop up. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [ME, PICKS, MAYA, TESTER, LEO] = [1, 2, 3, 4, 5].map(id)
const DEVICE = id(60)
const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS location text, ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS timezone text, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS hidden_from_discover boolean DEFAULT false, ADD COLUMN IF NOT EXISTS is_template boolean DEFAULT false;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS day text, ADD COLUMN IF NOT EXISTS order_index int;
CREATE TABLE IF NOT EXISTS user_preferences (user_id uuid PRIMARY KEY, privacy_preferences jsonb);
CREATE TABLE discover_events (event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE user_interactions (user_id uuid, itinerary_id uuid, interaction_type text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS saved_itineraries (user_id uuid, itinerary_id uuid, type text, created_at timestamptz DEFAULT now());
CREATE TABLE user_search_history (user_id uuid, search_query text, created_at timestamptz DEFAULT now());
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid, created_at timestamptz not null default now());
CREATE TABLE IF NOT EXISTS plan_starters (name text);
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(u = '${TESTER}'::uuid, false) $$;
CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$ SELECT 'x'::text, 0::bigint $$;
CREATE FUNCTION admin_metrics(p_from timestamptz, p_to timestamptz, p_include_excluded boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$
  select d.metric, d.value from discover_view_metrics(p_from, p_to, p_include_excluded) d $$;
`
const listable = /create or replace function public\.discover_title_listable[\s\S]*?\$\$;/.exec(readFileSync("supabase/migrations/127_public_by_default.sql", "utf8"))![0]

let base: PGlite
let db: PGlite
let next = 100
async function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row)
  await db.query(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row))
  return row.id as string
}
async function plan(stops: string[], over: Record<string, unknown> = {}) {
  const p = await insert("itineraries", { id: id(next++), user_id: PICKS, title: "oaxaca food tour", location: "Oaxaca, Mexico", kind: "trip", is_public: true, show_on_discover: true, start_date: "2027-03-05", ...over })
  for (const title of stops) await insert("activities", { id: id(next++), itinerary_id: p, user_id: (over.user_id as string) ?? PICKS, title, order_index: next })
  return p
}
const paris = (stops: string[], over: Record<string, unknown> = {}) => plan(stops, { title: "a week in paris", location: "Paris, France", ...over })
async function as<T>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
/** Stop names, best first. */
async function scores(who: string | null, ids: string[], device: string | null = null) {
  const rows = await as<{ title: string; score: number }>(who, `SELECT title, score FROM ranked_stops($1, $2)`, [ids, device])
  return Object.fromEntries(rows.map((r) => [r.title, r.score]))
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'tinerary picks'), ($3, 'maya'), ($4, 'TEST'), ($5, 'leo')`, [ME, PICKS, MAYA, TESTER, LEO])
  await db.exec(LIVE + listable)
  for (const file of ["123_stop_addresses", "149_suggested_stops", "150_stop_ranking"]) {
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

it("answers with the same stops as before, plus a score, and nothing for a plan that isn't on discover", async () => {
  const p = await plan(["Boulenc", "Mezcaloteca"])
  const q = await plan(["Itanoní"], { is_public: false })
  for (const who of [null, ME]) {
    const rows = await as<Record<string, unknown>>(who, `SELECT * FROM ranked_stops($1)`, [[p, q]])
    expect(rows.map(({ score, ...row }) => (expect(typeof score).toBe("number"), row))).toEqual(await as(who, `SELECT * FROM suggested_stops($1)`, [[p, q]]))
  }
  expect(await as(ME, `SELECT * FROM stop_scores($1)`, [[q]])).toEqual([])
})

it("popular: in more people's plans, then added more often, then in a plan people save and steal", async () => {
  const p = await plan(["Breakfast at Boulenc", "Itanoní", "Jalatlaco"])
  const q = await plan(["boulenc", "Hierve el Agua"], { user_id: MAYA })
  const theirs = await plan([], { user_id: LEO, is_public: false })
  await as(LEO, `INSERT INTO activities (id, itinerary_id, user_id, title, suggested_from) VALUES ($1, $2, $3, 'Itanoni', $4)`, [id(next++), theirs, LEO, p])
  let s = await scores(null, [p, q])
  expect(s["Breakfast at Boulenc"]).toBe(s["boulenc"])
  expect(s["boulenc"]).toBeGreaterThan(s["Itanoní"])
  expect(s["Itanoní"]).toBeGreaterThan(s["Jalatlaco"])
  expect(s["Jalatlaco"]).toBe(s["Hierve el Agua"])
  await insert("saved_itineraries", { user_id: LEO, itinerary_id: q, type: "save" })
  s = await scores(null, [p, q])
  expect(s["Hierve el Agua"]).toBeGreaterThan(s["Jalatlaco"])
})

it("one person can't push their own: a second plan of theirs, their own opens and test accounts count for nothing", async () => {
  const p = await plan(["Itanoní"])
  const q = await plan(["itanoni", "Boulenc"])
  for (const who of [PICKS, TESTER]) {
    await insert("user_interactions", { user_id: who, itinerary_id: q, interaction_type: "view" })
    await insert("saved_itineraries", { user_id: who, itinerary_id: q, type: "save" })
  }
  expect(await scores(null, [p, q])).toEqual({ "Itanoní": 0, itanoni: 0, Boulenc: 0 })
})

it("yours: what they make, save, open and search for elsewhere moves that kind of stop up, for them only", async () => {
  const p = await plan(["Rufino Tamayo museum", "Tlayudas Libres", "Hierve el Agua hike"])
  for (let i = 0; i < 4; i += 1) await paris(["quiet corner"])
  await paris(["Louvre museum", "Orsay gallery"], { user_id: ME, is_public: false })
  let s = await scores(ME, [p])
  expect(s["Rufino Tamayo museum"]).toBeGreaterThan(s["Tlayudas Libres"])
  expect(await scores(MAYA, [p])).toEqual({ "Rufino Tamayo museum": 0, "Tlayudas Libres": 0, "Hierve el Agua hike": 0 })

  await insert("user_search_history", { user_id: MAYA, search_query: "ramen in tokyo" })
  s = await scores(MAYA, [p])
  expect(s["Tlayudas Libres"]).toBeGreaterThan(s["Rufino Tamayo museum"])

  const alps = await plan(["Mont Blanc trail"], { user_id: LEO, location: "Chamonix, France" })
  await insert("discover_events", { event_type: "card_opened", itinerary_id: alps, visitor_id: DEVICE })
  s = await scores(null, [p], DEVICE)
  expect(s["Hierve el Agua hike"]).toBeGreaterThan(s["Tlayudas Libres"])
  expect((await scores(null, [p]))["Hierve el Agua hike"]).toBe(0)
})

it("turning personalized recommendations off leaves only what everyone gets", async () => {
  const p = await plan(["Rufino Tamayo museum", "Tlayudas Libres"])
  for (let i = 0; i < 4; i += 1) await paris(["quiet corner"])
  await paris(["Louvre museum"], { user_id: ME, is_public: false })
  await insert("user_preferences", { user_id: ME, privacy_preferences: JSON.stringify({ personalizedRecs: false }) })
  expect(await scores(ME, [p])).toEqual(await scores(null, [p]))
  await db.exec(`UPDATE user_preferences SET privacy_preferences = '{"personalizedRecs": true}'`)
  expect(await scores(ME, [p])).not.toEqual(await scores(null, [p]))
})

it("buzz: a word the busy plans share moves up, once 3 plans by 2 people in 2 places use it", async () => {
  const p = await plan(["Rooftop at Casa", "Walk Jalatlaco"], { user_id: LEO })
  const a = await paris(["rooftop at sundown"])
  const b = await paris(["a rooftop somewhere"], { user_id: MAYA })
  for (let i = 0; i < 6; i += 1) await paris(["quiet corner"])
  expect((await scores(null, [p]))["Rooftop at Casa"]).toBe(0)
  for (const itinerary_id of [a, b]) for (const visitor_id of [70, 71, 72].map(id)) await insert("discover_events", { event_type: "card_opened", itinerary_id, visitor_id })
  const s = await scores(null, [p])
  expect(s["Rooftop at Casa"]).toBeGreaterThan(0)
  expect(s["Walk Jalatlaco"]).toBe(0)
  // One city's own names aren't buzz.
  await db.query(`UPDATE itineraries SET location = 'Oaxaca, Mexico'`)
  expect((await scores(null, [p]))["Rooftop at Casa"]).toBe(0)
  await db.query(`UPDATE itineraries SET location = 'Paris, France' WHERE id <> $1`, [p])
  expect((await scores(null, [p]))["Rooftop at Casa"]).toBeGreaterThan(0)
  await db.exec(`UPDATE discover_events SET created_at = now() - interval '60 days'`)
  expect((await scores(null, [p]))["Rooftop at Casa"]).toBe(0)
})

it("names a stop the same way the screen does", async () => {
  const names = ["Breakfast at Boulenc", "The Alamo", "Café du Monde’s beignets", "Mole & mezcal", "  Itanoní  ", "the", "東京タワー"]
  const { rows } = await db.query<{ k: string }>(`SELECT stop_name_key(t) k FROM unnest($1::text[]) WITH ORDINALITY x(t, n) ORDER BY n`, [names])
  expect(rows.map((r) => r.k)).toEqual(names.map(stopKey))
})
