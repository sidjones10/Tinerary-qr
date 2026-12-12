/**
 * Story 62: new trips and events default to public.
 * Runs migration 127 (with 114 and 120 under it) in a real Postgres (PGlite).
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text, avatar_url text, is_admin boolean DEFAULT false, role text);
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT is_admin FROM profiles WHERE id = u), false) $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, slug text, kind text, start_date date, end_date date,
  date_tbd boolean DEFAULT false, location text, share_precise_location boolean DEFAULT true, image_url text,
  is_public boolean DEFAULT true, show_on_discover boolean DEFAULT false, is_template boolean DEFAULT false,
  is_featured boolean DEFAULT false, stolen_from_id uuid, currency text,
  extras_photos boolean DEFAULT false, extras_packing boolean DEFAULT false,
  extras_expenses boolean DEFAULT false, extras_comments boolean DEFAULT false,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE activities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, title text, start_time text, order_index int, created_at timestamptz DEFAULT now());
CREATE TABLE saved_itineraries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, type text);
CREATE TABLE itinerary_metrics (itinerary_id uuid PRIMARY KEY, view_count int DEFAULT 0, share_count int DEFAULT 0, like_count int DEFAULT 0, comment_count int DEFAULT 0);
CREATE TABLE plan_starters (slug text PRIMARY KEY, name text, is_active boolean DEFAULT true);
CREATE TABLE event_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, url text, caption text,
  day int, taken_at timestamptz, width int, height int, hidden_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE packing_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, name text, quantity int, hidden_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE packing_ticks (item_id uuid, user_id uuid);
CREATE FUNCTION trip_steal_count(p uuid) RETURNS int LANGUAGE sql STABLE AS $$ SELECT count(*)::int FROM itineraries WHERE stolen_from_id = p $$;
CREATE FUNCTION trip_first_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'someone' $$;
-- Owner, or a visitor to anything with a working link.
CREATE FUNCTION trip_extras_role(p uuid, t uuid default null) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN i.user_id = auth.uid() THEN 'owner' WHEN i.is_public THEN 'visitor' END FROM itineraries i WHERE i.id = p $$;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = id(900)
const OTHER = id(901)
let db: PGlite

async function plan(n: number, values: { title: string; location?: string | null; listed?: boolean; user?: string; photos?: boolean }) {
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, location, show_on_discover, extras_photos, extras_packing) VALUES ($1, $2, $3, $4, $5, $6, true)`,
    [id(n), values.user ?? OWNER, values.title, values.location ?? null, values.listed ?? true, values.photos ?? true],
  )
  await db.query(`INSERT INTO activities (itinerary_id, title, order_index) VALUES ($1, 'stop', 0)`, [id(n)])
  await db.query(`INSERT INTO event_photos (itinerary_id, user_id, url) VALUES ($1, $2, 'https://x/p.jpg')`, [id(n), values.user ?? OWNER])
  await db.query(`INSERT INTO packing_items (itinerary_id, user_id, name) VALUES ($1, $2, 'sunscreen')`, [id(n), values.user ?? OWNER])
}

const feed = async () => (await db.query<{ title: string }>(`SELECT title FROM discover_cards(null, 60, 0, '2026-12-12'::date)`)).rows.map((r) => r.title)

async function as<T = any>(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(uid ? `SET test.uid = '${uid}'; SET ROLE authenticated;` : `SET ROLE anon;`)
  try {
    return await db.query<T>(sql, params)
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

let before: { id: string; show_on_discover: boolean; is_public: boolean }[] = []

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(readFileSync("supabase/migrations/114_discover_ranking.sql", "utf8"))
  await db.exec(`ALTER TABLE itineraries ADD COLUMN hidden_from_discover boolean DEFAULT false;`)
  await db.exec((readFileSync("supabase/migrations/120_hide_from_discover.sql", "utf8").match(/create or replace function public\.discover_cards[\s\S]*?\$\$;\n/i) ?? [""])[0])
  await db.query(`INSERT INTO profiles (id, name, username) VALUES ($1, 'maya', 'maya'), ($2, 'jo', 'jo')`, [OWNER, OTHER])
  await db.query(`INSERT INTO plan_starters (slug, name) VALUES ('weekend-away', 'weekend away'), ('game-night', 'game night')`)
  // Made before story 62: some listed, some private, one with photos off.
  await plan(1, { title: "austin weekend", location: "Austin, TX" })
  await plan(2, { title: "birthday dinner", listed: false })
  await plan(3, { title: "lake day", location: "Canyon Lake", photos: false })
  await plan(4, { title: "jo's crawl", location: "San Antonio", user: OTHER })
  // Listed but should not be: empty, or an untouched ready-made title with no place.
  await plan(5, { title: "  " })
  await plan(6, { title: "untitled trip" })
  await plan(7, { title: "weekend away", location: "" })
  // Ready-made titles WITH a place are fine.
  await plan(8, { title: "game night", location: "Dallas" })
  await plan(9, { title: "untitled event", location: "Houston" })
  before = (await db.query<any>(`SELECT id, show_on_discover, is_public FROM itineraries ORDER BY id`)).rows
  await db.exec(readFileSync("supabase/migrations/127_public_by_default.sql", "utf8"))
  await db.exec(`GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, anon; GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated, anon;`)
})

describe("the migration", () => {
  it("leaves every existing trip's setting exactly as it was", async () => {
    const after = (await db.query<any>(`SELECT id, show_on_discover, is_public FROM itineraries ORDER BY id`)).rows
    expect(after).toEqual(before)
  })

  it("keeps photos public on plans already showing them to visitors", async () => {
    const rows = (await db.query<{ title: string; photos_public: boolean }>(`SELECT title, photos_public FROM itineraries WHERE id IN ($1, $2, $3)`, [id(1), id(2), id(3)])).rows
    const by = Object.fromEntries(rows.map((r) => [r.title, r.photos_public]))
    expect(by).toEqual({ "austin weekend": true, "birthday dinner": false, "lake day": false })
  })

  it("gives new plans photos that are group only, and accounts that are not private", async () => {
    await db.query(`INSERT INTO itineraries (id, user_id, title) VALUES ($1, $2, 'fresh')`, [id(50), OWNER])
    const row = (await db.query<any>(`SELECT photos_public FROM itineraries WHERE id = $1`, [id(50)])).rows[0]
    expect(row.photos_public).toBe(false)
    const p = (await db.query<any>(`SELECT private_account FROM profiles WHERE id = $1`, [OWNER])).rows[0]
    expect(p.private_account).toBe(false)
    await db.query(`DELETE FROM itineraries WHERE id = $1`, [id(50)])
  })
})

describe("discover lists a public plan only with a real title", () => {
  it("leaves out an empty title and an untouched ready-made title with no place", async () => {
    const titles = await feed()
    expect(titles).toContain("austin weekend")
    expect(titles).toContain("game night")
    expect(titles).toContain("untitled event")
    expect(titles).not.toContain("  ")
    expect(titles).not.toContain("untitled trip")
    expect(titles).not.toContain("weekend away")
    expect(titles).not.toContain("birthday dinner")
  })
})

describe("what a visitor to a public plan gets", () => {
  it("no packing list, and photos only when the owner made them public", async () => {
    const off = (await as<{ x: any }>(null, `SELECT trip_extras($1) AS x`, [id(3)])).rows[0].x
    expect(off.packing).toBeUndefined()
    expect(off.photos).toBeUndefined()
    expect(off.photos_public).toBe(false)
    const on = (await as<{ x: any }>(null, `SELECT trip_extras($1) AS x`, [id(1)])).rows[0].x
    expect(on.packing).toBeUndefined()
    expect(on.photos).toHaveLength(1)
  })

  it("reading the tables directly follows the same rule", async () => {
    expect((await as<{ v: boolean }>(null, `SELECT trip_extra_visible($1, 'packing') AS v`, [id(1)])).rows[0].v).toBe(false)
    expect((await as<{ v: boolean }>(null, `SELECT trip_extra_visible($1, 'photos') AS v`, [id(1)])).rows[0].v).toBe(true)
    expect((await as<{ v: boolean }>(null, `SELECT trip_extra_visible($1, 'photos') AS v`, [id(3)])).rows[0].v).toBe(false)
  })

  it("the owner sees everything and can make photos public", async () => {
    const mine = (await as<{ x: any }>(OWNER, `SELECT trip_extras($1) AS x`, [id(3)])).rows[0].x
    expect(mine.packing).toHaveLength(1)
    await as(OWNER, `SELECT trip_extras_switch($1, 'photos', true)`, [id(3)])
    // Photos switched on are still group only until the owner makes them public.
    expect((await as<{ x: any }>(null, `SELECT trip_extras($1) AS x`, [id(3)])).rows[0].x.photos).toBeUndefined()
    await as(OWNER, `SELECT trip_extras_switch($1, 'photos_public', true)`, [id(3)])
    const now = (await as<{ x: any }>(null, `SELECT trip_extras($1) AS x`, [id(3)])).rows[0].x
    expect(now.photos).toHaveLength(1)
    await expect(as(OTHER, `SELECT trip_extras_switch($1, 'photos_public', false)`, [id(3)])).rejects.toThrow()
  })
})

describe("switching an account to private", () => {
  it("changes no trip unless the owner says so", async () => {
    const res = await as<{ n: number }>(OWNER, `SELECT set_private_account(true, false) AS n`)
    expect(res.rows[0].n).toBe(0)
    expect((await db.query<any>(`SELECT private_account FROM profiles WHERE id = $1`, [OWNER])).rows[0].private_account).toBe(true)
    expect((await db.query<any>(`SELECT show_on_discover FROM itineraries WHERE id = $1`, [id(1)])).rows[0].show_on_discover).toBe(true)
  })

  it("makes only their own public plans private when asked", async () => {
    const res = await as<{ n: number }>(OWNER, `SELECT set_private_account(true, true) AS n`)
    expect(res.rows[0].n).toBe(7)
    const mine = (await db.query<any>(`SELECT count(*)::int AS n FROM itineraries WHERE user_id = $1 AND show_on_discover`, [OWNER])).rows[0].n
    expect(mine).toBe(0)
    const theirs = (await db.query<any>(`SELECT show_on_discover FROM itineraries WHERE id = $1`, [id(4)])).rows[0].show_on_discover
    expect(theirs).toBe(true)
  })

  it("can be read by anyone, as a yes or no", async () => {
    expect((await as<{ v: boolean }>(null, `SELECT account_is_private($1) AS v`, [OWNER])).rows[0].v).toBe(true)
    expect((await as<{ v: boolean }>(null, `SELECT account_is_private($1) AS v`, [OTHER])).rows[0].v).toBe(false)
  })

  it("can be switched back off, and needs someone signed in", async () => {
    await as(OWNER, `SELECT set_private_account(false, false)`)
    expect((await db.query<any>(`SELECT private_account FROM profiles WHERE id = $1`, [OWNER])).rows[0].private_account).toBe(false)
    await expect(as(null, `SELECT set_private_account(true, true)`)).rejects.toThrow()
  })
})
