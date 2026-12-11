/**
 * Migration 114: discover is ranked inside Supabase (Sid, 11 Dec 2026).
 * Runs the migration's SQL in a real Postgres (PGlite) and checks the order
 * discover_cards() gives back.
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text, avatar_url text);
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, slug text, kind text, start_date date, end_date date,
  date_tbd boolean DEFAULT false, location text, share_precise_location boolean DEFAULT true, image_url text,
  is_public boolean DEFAULT true, show_on_discover boolean DEFAULT true, is_template boolean DEFAULT false,
  is_featured boolean DEFAULT false, stolen_from_id uuid,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE activities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, title text, start_time text, order_index int, created_at timestamptz DEFAULT now());
CREATE TABLE saved_itineraries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, type text);
CREATE TABLE itinerary_metrics (itinerary_id uuid PRIMARY KEY, view_count int DEFAULT 0, share_count int DEFAULT 0, like_count int DEFAULT 0, comment_count int DEFAULT 0);
CREATE FUNCTION trip_steal_count(p uuid) RETURNS int LANGUAGE sql STABLE AS $$ SELECT count(*)::int FROM itineraries WHERE stolen_from_id = p $$;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = id(999)

let db: PGlite

async function plan(n: number, fields: Record<string, unknown>, stops = 3) {
  const row: Record<string, unknown> = { id: id(n), user_id: OWNER, title: `plan ${n}`, ...fields }
  if (row.created_at) row.updated_at = row.created_at
  const cols = Object.keys(row)
  const vals = Object.values(row)
  await db.query(`INSERT INTO itineraries (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, vals)
  for (let i = 0; i < stops; i++) await db.query(`INSERT INTO activities (itinerary_id, title, order_index) VALUES ($1, $2, $3)`, [id(n), `stop ${i}`, i])
}

const order = async (today = "2026-12-11") =>
  (await db.query<{ title: string }>(`SELECT title FROM discover_cards(null, 60, 0, $1::date)`, [today])).rows.map((r) => r.title)

const score = async (args: string) => Number((await db.query<{ s: string }>(`SELECT discover_score(${args}) AS s`)).rows[0].s)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(readFileSync("supabase/migrations/114_discover_ranking.sql", "utf8"))
  await db.query(`INSERT INTO profiles (id, name, username) VALUES ($1, 'maya', 'maya')`, [OWNER])
})

describe("discover_score", () => {
  const base = (over: boolean, featured = false) =>
    `${featured}, 0, 0, 0, 0, 0, 0, now(), now(), true, 3, false, ${over}`
  it("a plan that is over scores lower than the same plan still to come, but above zero", async () => {
    const upcoming = await score(base(false))
    const past = await score(base(true))
    expect(past).toBeLessThan(upcoming)
    expect(past).toBeGreaterThan(0)
  })
  it("featured always leads", async () => {
    expect(await score(base(true, true))).toBeGreaterThan(await score(`false, 999, 999, 999, 999, 999, 999, now(), now(), true, 9, true, false`))
  })
  it("engagement counts, on a log scale capped at its 35%", async () => {
    const none = await score(base(false))
    const some = await score(`false, 5, 5, 50, 0, 0, 0, now(), now(), true, 3, false, false`)
    const huge = await score(`false, 99999, 99999, 99999, 0, 0, 0, now(), now(), true, 3, false, false`)
    expect(some).toBeGreaterThan(none)
    expect(huge - none).toBeCloseTo(0.35, 5)
  })
  it("freshness fades with age", async () => {
    const fresh = await score(base(false))
    const old = await score(`false, 0, 0, 0, 0, 0, 0, now() - interval '90 days', now(), true, 3, false, false`)
    expect(old).toBeLessThan(fresh)
  })
})

describe("discover_cards order", () => {
  beforeAll(async () => {
    await plan(1, { title: "mardi gras weekend", start_date: "2026-02-04", end_date: "2026-02-06", location: "New Orleans, LA", created_at: "2026-12-10" })
    await plan(2, { title: "lisbon in spring", start_date: "2027-04-02", end_date: "2027-04-06", location: "Lisbon", created_at: "2026-12-01" })
    await plan(3, { title: "someday in marfa", location: "Marfa, TX", created_at: "2026-12-01" })
    await plan(4, { title: "big bend", start_date: "2026-03-01", end_date: "2026-03-04", location: "Big Bend", created_at: "2026-12-01", image_url: "x.jpg" })
    for (let i = 0; i < 6; i++) await plan(100 + i, { title: `copy ${i}`, stolen_from_id: id(4), is_public: false, show_on_discover: false })
    await db.query(`INSERT INTO itinerary_metrics (itinerary_id, view_count) VALUES ($1, 400)`, [id(4)])
    await plan(5, { title: "half done", start_date: "2027-01-10", created_at: "2026-12-01" }, 1)
    await plan(6, { title: "editor's pick", start_date: "2025-01-01", created_at: "2025-01-01", is_featured: true })
  })

  it("keeps every public plan, including ones that are over", async () => {
    const titles = await order()
    expect(titles).toEqual(expect.arrayContaining(["mardi gras weekend", "lisbon in spring", "someday in marfa", "big bend", "half done", "editor's pick"]))
    expect(titles).toHaveLength(6)
  })

  it("featured first; a past plan can rank high on engagement; a bare plan sinks", async () => {
    const titles = await order()
    expect(titles[0]).toBe("editor's pick")
    // big bend is over but stolen 6 times with 400 views: it beats the brand-new plan that is over.
    expect(titles.indexOf("big bend")).toBeLessThan(titles.indexOf("mardi gras weekend"))
    // still to come beats over, even against a plan made 9 days later.
    expect(titles.indexOf("lisbon in spring")).toBeLessThan(titles.indexOf("mardi gras weekend"))
    // one stop and no place: last.
    expect(titles.at(-1)).toBe("half done")
  })

  it("'over' uses the viewer's day: a plan ending today is not over", async () => {
    // On 6 Feb 2026, its last day, mardi gras weekend is not over and outranks lisbon; on 7 Feb it is over.
    const on6 = await order("2026-02-06")
    const on7 = await order("2026-02-07")
    expect(on6.indexOf("mardi gras weekend")).toBeLessThan(on6.indexOf("lisbon in spring"))
    expect(on7.indexOf("mardi gras weekend")).toBeGreaterThan(on7.indexOf("lisbon in spring"))
  })

  it("lists of known ids keep the order given", async () => {
    const r = await db.query<{ title: string }>(`SELECT title FROM discover_cards($1::uuid[], 60, 0, null)`, [[id(3), id(1), id(6)]])
    expect(r.rows.map((x) => x.title)).toEqual(["someday in marfa", "mardi gras weekend", "editor's pick"])
  })

  it("works without p_today, and the old 3-argument call still resolves", async () => {
    const r = await db.query(`SELECT count(*)::int AS n FROM discover_cards(null, 60, 0)`)
    expect((r.rows[0] as any).n).toBe(6)
  })
})
