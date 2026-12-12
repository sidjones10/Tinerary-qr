/**
 * Story 64: each photo has one caption, written by whoever added it and
 * editable by them and the owner, and on a trip it can be filed under a day.
 * Runs migration 126 in a real Postgres (PGlite).
 */
import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const MIGRATION = "supabase/migrations/126_photo_captions_days.sql"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text);
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, kind text, start_date date, end_date date,
  is_public boolean DEFAULT false, show_on_discover boolean DEFAULT false, currency text,
  extras_photos boolean DEFAULT true, extras_packing boolean DEFAULT false,
  extras_expenses boolean DEFAULT false, extras_comments boolean DEFAULT false
);
CREATE TABLE event_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, storage_path text, url text,
  caption text, width int, height int, file_size int, mime_type text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), hidden_at timestamptz
);
CREATE TABLE packing_items (id uuid, itinerary_id uuid, user_id uuid, name text, quantity int, created_at timestamptz, hidden_at timestamptz);
CREATE TABLE packing_ticks (item_id uuid, user_id uuid);
CREATE TABLE comments (id uuid, itinerary_id uuid, user_id uuid, content text, created_at timestamptz, hidden_at timestamptz);
CREATE TABLE expenses (id uuid, itinerary_id uuid, user_id uuid, title text, description text, amount numeric, currency text, date date, category text, paid_by_user_id uuid, created_at timestamptz, hidden_at timestamptz);
CREATE TABLE expense_splits (expense_id uuid, user_id uuid, amount numeric, is_paid boolean);
CREATE TABLE expense_payments (id uuid, itinerary_id uuid, from_user uuid, to_user uuid, amount numeric, created_at timestamptz, hidden_at timestamptz);
CREATE TABLE itinerary_attendees (itinerary_id uuid, user_id uuid);
CREATE TABLE itinerary_invitations (itinerary_id uuid, invitee_id uuid, status text);
-- Who someone is to the trip, as the real trip_extras_role decides it: here, a lookup.
CREATE TABLE test_roles (itinerary_id uuid, user_id uuid, role text);
CREATE FUNCTION trip_extras_role(p_itinerary_id uuid, p_guest_token uuid DEFAULT null) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT role FROM test_roles WHERE itinerary_id = p_itinerary_id AND user_id = auth.uid()), 'visitor')
$$;
CREATE FUNCTION trip_first_name(p_user_id uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT name FROM profiles WHERE id = p_user_id), 'someone') $$;
CREATE FUNCTION trip_is_going(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const TRIP = id(1)
const EVENT = id(2)
const OWNER = id(10)
const PRIYA = id(11)
const JO = id(12)
let db: PGlite

async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

const path = (trip: string, who: string, n: number) => `${trip}/${who}-1700000000-${n}.jpg`
const url = (p: string) => `https://x.supabase.co/storage/v1/object/public/event-photos/${p}`

async function add(who: string, trip: string, n: number, caption: string | null, day: number | null) {
  const p = path(trip, who, n)
  const [row] = await as<{ id: string }>(
    who,
    `SELECT trip_photo_add($1, $2, $3, 'image/jpeg', 1000, $4, $5, 2000, 1500) AS id`,
    [trip, p, url(p), caption, day],
  )
  return row.id
}

async function photos(who: string, trip: string) {
  const [row] = await as<{ x: { photos?: Record<string, unknown>[] } }>(who, `SELECT trip_extras($1) AS x`, [trip])
  return row.x.photos ?? []
}

async function fails(who: string, sql: string, params: unknown[]) {
  await expect(as(who, sql, params)).rejects.toThrow()
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  if (existsSync(MIGRATION)) await db.exec(readFileSync(MIGRATION, "utf8"))
  await db.exec(`GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated; GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated;`)
  await db.query(`INSERT INTO profiles VALUES ($1, 'Maya', 'maya'), ($2, 'Priya', 'priya'), ($3, 'Jo', 'jo')`, [OWNER, PRIYA, JO])
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, kind, start_date, end_date) VALUES
     ($1, $3, 'lake weekend', 'trip', '2027-02-05', '2027-02-07'),
     ($2, $3, 'birthday dinner', 'event', '2027-02-05', '2027-02-05')`,
    [TRIP, EVENT, OWNER],
  )
  await db.query(
    `INSERT INTO test_roles VALUES ($1, $3, 'owner'), ($1, $4, 'group'), ($1, $5, 'group'), ($2, $3, 'owner'), ($2, $4, 'group')`,
    [TRIP, EVENT, OWNER, PRIYA, JO],
  )
})

describe("story 64: photo captions and days", () => {
  it("keeps the caption and day given when a photo is added, and sends them back", async () => {
    await add(PRIYA, TRIP, 1, "  sunset off the dock  ", 2)
    const [p] = await photos(PRIYA, TRIP)
    expect(p.caption).toBe("sunset off the dock")
    expect(p.day).toBe(2)
    expect(p.can_edit).toBe(true)
    expect(p.width).toBe(2000)
  })

  it("only the person who added it and the owner can change a caption", async () => {
    const photo = await add(PRIYA, TRIP, 2, null, null)
    await as(PRIYA, `SELECT trip_photo_edit($1, 'the boat', null)`, [photo])
    await as(OWNER, `SELECT trip_photo_edit($1, 'the boat, again', 1)`, [photo])
    await fails(JO, `SELECT trip_photo_edit($1, 'mine now', null)`, [photo])
    const p = (await photos(JO, TRIP)).find((x) => x.id === photo)!
    expect(p.caption).toBe("the boat, again")
    expect(p.day).toBe(1)
    expect(p.can_edit).toBe(false)
  })

  it("an empty caption is no caption, and a day outside the trip is refused", async () => {
    const photo = await add(PRIYA, TRIP, 3, "x", 1)
    await as(PRIYA, `SELECT trip_photo_edit($1, '   ', null)`, [photo])
    expect((await photos(PRIYA, TRIP)).find((x) => x.id === photo)!.caption).toBeNull()
    await fails(PRIYA, `SELECT trip_photo_edit($1, null, 4)`, [photo])
    await fails(PRIYA, `SELECT trip_photo_edit($1, null, 0)`, [photo])
  })

  it("events have no days", async () => {
    await add(PRIYA, EVENT, 4, "cake", 1)
    const [p] = await photos(PRIYA, EVENT)
    expect(p.day).toBeNull()
  })

  it("a visitor to a group-only trip still gets no photos", async () => {
    const [row] = await as<{ x: Record<string, unknown> }>(id(99), `SELECT trip_extras($1) AS x`, [TRIP])
    expect(row.x.photos).toBeUndefined()
  })
})
