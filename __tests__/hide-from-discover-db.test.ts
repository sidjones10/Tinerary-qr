/**
 * Story 78: an admin can hide a plan from discover without touching it.
 * Runs migrations 114 and 120 in a real Postgres (PGlite).
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text, avatar_url text, is_admin boolean DEFAULT false);
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT is_admin FROM profiles WHERE id = u), false) $$;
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
const OWNER = id(900)
const ADMIN = id(901)
let db: PGlite

async function plan(n: number, title: string) {
  await db.query(`INSERT INTO itineraries (id, user_id, title) VALUES ($1, $2, $3)`, [id(n), OWNER, title])
  await db.query(`INSERT INTO activities (itinerary_id, title, order_index) VALUES ($1, 'stop', 0)`, [id(n)])
}

const feed = async () => (await db.query<{ title: string }>(`SELECT title FROM discover_cards(null, 60, 0, '2026-12-11'::date)`)).rows.map((r) => r.title)

async function asUser(uid: string, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`)
  try {
    return await db.query(sql, params)
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(readFileSync("supabase/migrations/114_discover_ranking.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/120_hide_from_discover.sql", "utf8"))
  await db.query(`INSERT INTO profiles (id, name, username) VALUES ($1, 'maya', 'maya')`, [OWNER])
  await db.query(`INSERT INTO profiles (id, name, username, is_admin) VALUES ($1, 'sid', 'sid', true)`, [ADMIN])
  await db.exec(`GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated; GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated;`)
  await plan(1, "austin weekend")
  await plan(2, "birthday dinner")
})

describe("hide from discover", () => {
  it("starts with nothing hidden", async () => {
    expect((await feed()).sort()).toEqual(["austin weekend", "birthday dinner"])
  })

  it("a hidden plan leaves the discover feed but keeps its own public setting", async () => {
    await db.query(`UPDATE itineraries SET hidden_from_discover = true WHERE id = $1`, [id(2)])
    expect(await feed()).toEqual(["austin weekend"])
    const row = (await db.query<any>(`SELECT is_public, show_on_discover FROM itineraries WHERE id = $1`, [id(2)])).rows[0]
    expect(row).toEqual({ is_public: true, show_on_discover: true })
  })

  it("a list of known ids (a profile, saves) still includes it", async () => {
    const rows = (await db.query<{ title: string }>(`SELECT title FROM discover_cards(ARRAY[$1, $2]::uuid[], 60, 0)`, [id(1), id(2)])).rows
    expect(rows.map((r) => r.title)).toEqual(["austin weekend", "birthday dinner"])
  })

  it("the owner can't unhide their own plan; the change is put back and the rest of the save goes through", async () => {
    await asUser(OWNER, `UPDATE itineraries SET hidden_from_discover = false, title = 'birthday dinner!' WHERE id = $1`, [id(2)])
    const row = (await db.query<any>(`SELECT hidden_from_discover, title FROM itineraries WHERE id = $1`, [id(2)])).rows[0]
    expect(row).toEqual({ hidden_from_discover: true, title: "birthday dinner!" })
  })

  it("an admin can unhide, and the plan is back on discover", async () => {
    await asUser(ADMIN, `UPDATE itineraries SET hidden_from_discover = false WHERE id = $1`, [id(2)])
    expect((await feed()).sort()).toEqual(["austin weekend", "birthday dinner!"])
  })

  it("a hide needs a reason, and a plan has at most one open hide", async () => {
    await expect(db.query(`INSERT INTO discover_hides (itinerary_id, reason, hidden_by) VALUES ($1, '  ', $2)`, [id(1), ADMIN])).rejects.toThrow()
    await db.query(`INSERT INTO discover_hides (itinerary_id, reason, hidden_by) VALUES ($1, 'spam links', $2)`, [id(1), ADMIN])
    await expect(db.query(`INSERT INTO discover_hides (itinerary_id, reason, hidden_by) VALUES ($1, 'again', $2)`, [id(1), ADMIN])).rejects.toThrow()
    await db.query(`UPDATE discover_hides SET unhidden_at = now(), unhidden_by = $2 WHERE itinerary_id = $1`, [id(1), ADMIN])
    await db.query(`INSERT INTO discover_hides (itinerary_id, reason, hidden_by) VALUES ($1, 'again', $2)`, [id(1), ADMIN])
    const n = (await db.query<{ c: number }>(`SELECT count(*)::int AS c FROM discover_hides WHERE itinerary_id = $1`, [id(1)])).rows[0].c
    expect(n).toBe(2)
  })

  it("the reason is readable by the owner and admins, not by anyone else", async () => {
    const stranger = id(902)
    await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'zed')`, [stranger])
    const seen = async (uid: string) => (await asUser(uid, `SELECT reason FROM discover_hides WHERE itinerary_id = $1 AND unhidden_at IS NULL`, [id(1)])).rows.length
    expect(await seen(OWNER)).toBe(1)
    expect(await seen(ADMIN)).toBe(1)
    expect(await seen(stranger)).toBe(0)
  })
})
