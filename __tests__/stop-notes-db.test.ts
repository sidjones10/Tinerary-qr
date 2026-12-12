/**
 * Story 90: notes are hidden the same way addresses are.
 * Runs migrations 123 and 130 in a real Postgres (PGlite), as the roles the API uses.
 */
import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const MIGRATION = "supabase/migrations/130_private_notes.sql"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, description text, location text,
  is_public boolean DEFAULT true, show_on_discover boolean DEFAULT false
);
CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid REFERENCES itineraries(id) ON DELETE CASCADE,
  user_id uuid, title text, description text, location text, order_index int
);
CREATE TABLE itinerary_attendees (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, role text);
CREATE TABLE itinerary_invitations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, invitee_id uuid, status text);
CREATE TABLE guest_rsvps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, guest_token uuid, first_name text, response text);
CREATE FUNCTION is_itinerary_cohost(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itinerary_attendees WHERE itinerary_id = p_itinerary_id AND user_id = p_user_id AND role IN ('admin', 'owner'))
$$;
-- As live (stories 59/62): who is on the plan.
CREATE FUNCTION itinerary_is_shareable(p_itinerary_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itineraries i WHERE i.id = p_itinerary_id AND i.is_public = true)
$$;
CREATE FUNCTION trip_extras_role(p_itinerary_id uuid, p_guest_token uuid DEFAULT NULL) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  select case
    when i.user_id = auth.uid() then 'owner'
    when exists (select 1 from itinerary_attendees a where a.itinerary_id = i.id and a.user_id = auth.uid() and a.role in ('owner', 'admin')) then 'owner'
    when exists (select 1 from itinerary_invitations v where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status in ('accepted', 'tentative'))
      or exists (select 1 from itinerary_attendees a where a.itinerary_id = i.id and a.user_id = auth.uid()
        and not exists (select 1 from itinerary_invitations v where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status = 'declined'))
      or (p_guest_token is not null and exists (select 1 from guest_rsvps g where g.itinerary_id = i.id and g.guest_token = p_guest_token and g.response in ('going', 'maybe')))
      then 'group'
    when itinerary_is_shareable(i.id) then 'visitor'
    else null
  end
  from itineraries i where i.id = p_itinerary_id
$$;
-- As live: anyone reads a plan, and its stops, when its link works.
ALTER TABLE itineraries ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_open ON itineraries FOR SELECT USING (is_public OR user_id = auth.uid());
CREATE POLICY write_own ON itineraries FOR ALL USING (user_id = auth.uid());
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_open ON activities FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = activities.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
CREATE POLICY write_own ON activities FOR ALL USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = activities.itinerary_id AND i.user_id = auth.uid())
);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated;
GRANT SELECT ON itineraries, activities TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON itineraries, activities TO authenticated;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = id(1)
const FRIEND = id(2)
const STRANGER = id(3)
const COHOST = id(4)
const CANT = id(5)
const GUEST_IN = id(60)
const GUEST_CANT = id(61)

const PUBLIC_PLAN = id(100)
const PRIVATE_PLAN = id(101)
const OPEN_NOTES_PLAN = id(102)

const DOOR = "Door code 4471"
const RES = "Res for 6 under Marcus"
const TRIP_NOTE = "locker code 4471, spare key under the mat"
const PICKS = "book a timed ticket. allow two hours."

let db: PGlite

async function as<T>(role: "anon" | "authenticated", uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${role};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

const notes = (role: "anon" | "authenticated", uid: string | null, plan: string, token: string | null = null) =>
  as<{ note: string }>(role, uid, `SELECT note FROM trip_notes($1, $2) ORDER BY note`, [plan, token]).then((r) => r.map((x) => x.note))

const addresses = (role: "anon" | "authenticated", uid: string | null, plan: string, token: string | null = null) =>
  as<{ address: string }>(role, uid, `SELECT address FROM trip_stop_addresses($1, $2) ORDER BY address`, [plan, token]).then((r) =>
    r.map((x) => x.address),
  )

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  // Plans and stops as they are before the migration: notes sit in the open columns.
  await db.query(`INSERT INTO itineraries (id, user_id, title, description, show_on_discover) VALUES ($1, $2, 'maya turns 30', $3, true)`, [PUBLIC_PLAN, OWNER, TRIP_NOTE])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'just us', false)`, [PRIVATE_PLAN, OWNER])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'mont saint-michel', true)`, [OPEN_NOTES_PLAN, OWNER])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, location, order_index) VALUES ($1, $2, 'the house', $3, '22 Elm St, Austin, TX', 0)`, [id(200), PUBLIC_PLAN, DOOR])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, order_index) VALUES ($1, $2, 'dinner', $3, 1)`, [id(201), PUBLIC_PLAN, RES])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, order_index) VALUES ($1, $2, 'park', '   ', 2)`, [id(202), PUBLIC_PLAN])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, order_index) VALUES ($1, $2, 'the house', $3, 0)`, [id(210), PRIVATE_PLAN, DOOR])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, order_index) VALUES ($1, $2, 'abbey', $3, 0)`, [id(220), OPEN_NOTES_PLAN, PICKS])
  await db.query(`INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'admin')`, [PUBLIC_PLAN, COHOST])
  await db.query(`INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES ($1, $2, 'tentative')`, [PUBLIC_PLAN, FRIEND])
  await db.query(`INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES ($1, $2, 'declined')`, [PUBLIC_PLAN, CANT])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'dani', 'going')`, [PUBLIC_PLAN, GUEST_IN])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'jo', 'no')`, [PUBLIC_PLAN, GUEST_CANT])

  await db.exec(readFileSync("supabase/migrations/123_stop_addresses.sql", "utf8"))
  if (existsSync(MIGRATION)) await db.exec(readFileSync(MIGRATION, "utf8"))
  await db.query(`UPDATE itineraries SET show_notes_public = true WHERE id = $1`, [OPEN_NOTES_PLAN]).catch(() => undefined)
})

describe("story 90: no note text for people outside a public plan", () => {
  it("a logged-out visitor reading a public plan and its stops gets no note text", async () => {
    const trip = await as("anon", null, `SELECT * FROM itineraries WHERE id = $1`, [PUBLIC_PLAN])
    const stops = await as("anon", null, `SELECT * FROM activities WHERE itinerary_id = $1`, [PUBLIC_PLAN])
    expect(trip).toHaveLength(1)
    expect(stops).toHaveLength(3)
    expect(JSON.stringify([trip, stops])).not.toMatch(/4471|Marcus|spare key/)
  })

  it("a signed-in stranger reading the tables directly gets none either", async () => {
    const stops = await as("authenticated", STRANGER, `SELECT * FROM activities WHERE itinerary_id = $1`, [PUBLIC_PLAN])
    expect(JSON.stringify(stops)).not.toMatch(/4471|Marcus/)
  })

  it("nobody outside the plan can read the notes tables", async () => {
    await expect(as("anon", null, `SELECT * FROM stop_notes`)).rejects.toThrow(/permission denied/)
    await expect(as("anon", null, `SELECT * FROM plan_notes`)).rejects.toThrow(/permission denied/)
    expect(await as("authenticated", STRANGER, `SELECT * FROM stop_notes`)).toEqual([])
    expect(await as("authenticated", STRANGER, `SELECT * FROM plan_notes`)).toEqual([])
  })

  it("keeps every note exactly as typed; nothing is lost", async () => {
    const stop = (await db.query<{ note: string }>(`SELECT note FROM stop_notes ORDER BY activity_id`)).rows.map((r) => r.note)
    expect(stop).toEqual([DOOR, RES, DOOR, PICKS])
    const plan = (await db.query<{ note: string }>(`SELECT note FROM plan_notes`)).rows.map((r) => r.note)
    expect(plan).toEqual([TRIP_NOTE])
  })

  it("a stranger, logged out or signed in, gets no notes on a public plan", async () => {
    expect(await notes("anon", null, PUBLIC_PLAN)).toEqual([])
    expect(await notes("authenticated", STRANGER, PUBLIC_PLAN)).toEqual([])
  })

  it("people who answered \"can't\" get none either", async () => {
    expect(await notes("authenticated", CANT, PUBLIC_PLAN)).toEqual([])
    expect(await notes("anon", null, PUBLIC_PLAN, GUEST_CANT)).toEqual([])
  })

  it("the owner, co-hosts and people who said \"i'm in\" or \"maybe\" get them, the plan's own note too", async () => {
    const all = [DOOR, RES, TRIP_NOTE].sort()
    expect(await notes("authenticated", OWNER, PUBLIC_PLAN)).toEqual(all)
    expect(await notes("authenticated", COHOST, PUBLIC_PLAN)).toEqual(all)
    expect(await notes("authenticated", FRIEND, PUBLIC_PLAN)).toEqual(all)
    expect(await notes("anon", null, PUBLIC_PLAN, GUEST_IN)).toEqual(all)
  })

  it("a plan not on discover shows notes to anyone with the link, as addresses do", async () => {
    expect(await notes("anon", null, PRIVATE_PLAN)).toEqual([DOOR])
  })

  it("\"show notes to everyone\" opens them to every visitor (seed plans)", async () => {
    expect(await notes("anon", null, OPEN_NOTES_PLAN)).toEqual([PICKS])
  })

  it("the address switch does not open notes, and the notes switch does not open addresses", async () => {
    await db.query(`UPDATE itineraries SET show_exact_addresses = true WHERE id = $1`, [PUBLIC_PLAN])
    expect(await notes("anon", null, PUBLIC_PLAN)).toEqual([])
    await db.query(`UPDATE itineraries SET show_exact_addresses = false WHERE id = $1`, [PUBLIC_PLAN])
    await db.query(`INSERT INTO activities (id, itinerary_id, title, location) VALUES ($1, $2, 'hotel', '5 Oak Ln, Pontorson')`, [id(221), OPEN_NOTES_PLAN])
    expect(await addresses("anon", null, OPEN_NOTES_PLAN)).toEqual([])
  })
})

describe("story 90: addresses and notes follow one rule", () => {
  it("addresses still go to the same people as before", async () => {
    expect(await addresses("anon", null, PUBLIC_PLAN)).toEqual([])
    expect(await addresses("authenticated", STRANGER, PUBLIC_PLAN)).toEqual([])
    expect(await addresses("authenticated", CANT, PUBLIC_PLAN)).toEqual([])
    expect(await addresses("authenticated", OWNER, PUBLIC_PLAN)).toEqual(["22 Elm St, Austin, TX"])
    expect(await addresses("authenticated", COHOST, PUBLIC_PLAN)).toEqual(["22 Elm St, Austin, TX"])
    expect(await addresses("authenticated", FRIEND, PUBLIC_PLAN)).toEqual(["22 Elm St, Austin, TX"])
    expect(await addresses("anon", null, PUBLIC_PLAN, GUEST_IN)).toEqual(["22 Elm St, Austin, TX"])
  })

  it("sees_plan_details() is the one answer both use", async () => {
    const sees = async (role: "anon" | "authenticated", uid: string | null, plan: string, token: string | null = null) =>
      (await as<{ ok: boolean }>(role, uid, `SELECT sees_plan_details($1, $2) AS ok`, [plan, token]))[0].ok
    expect(await sees("anon", null, PUBLIC_PLAN)).toBe(false)
    expect(await sees("anon", null, PUBLIC_PLAN, GUEST_IN)).toBe(true)
    expect(await sees("authenticated", FRIEND, PUBLIC_PLAN)).toBe(true)
    expect(await sees("anon", null, PRIVATE_PLAN)).toBe(true)
  })
})

describe("story 90: later writes keep notes out of the open columns", () => {
  it("a new stop's note goes to stop_notes and the column stays empty", async () => {
    await as("authenticated", OWNER, `INSERT INTO activities (id, itinerary_id, title, description) VALUES ($1, $2, 'cabin', 'key in the blue pot')`, [id(300), PUBLIC_PLAN])
    expect((await db.query<{ description: string | null }>(`SELECT description FROM activities WHERE id = $1`, [id(300)])).rows[0].description).toBeNull()
    expect((await db.query<{ note: string }>(`SELECT note FROM stop_notes WHERE activity_id = $1`, [id(300)])).rows[0].note).toBe("key in the blue pot")
  })

  it("writing the empty column back as it was read leaves the note alone", async () => {
    await as("authenticated", OWNER, `UPDATE activities SET description = description, title = 'cabin!' WHERE id = $1`, [id(300)])
    await as("authenticated", OWNER, `UPDATE activities SET description = NULL WHERE id = $1`, [id(300)])
    expect((await db.query<{ note: string }>(`SELECT note FROM stop_notes WHERE activity_id = $1`, [id(300)])).rows[0].note).toBe("key in the blue pot")
  })

  it("changing a note replaces it; writing an empty string clears it", async () => {
    await as("authenticated", OWNER, `UPDATE activities SET description = 'key with the neighbour' WHERE id = $1`, [id(300)])
    expect((await db.query<{ note: string }>(`SELECT note FROM stop_notes WHERE activity_id = $1`, [id(300)])).rows[0].note).toBe("key with the neighbour")
    await as("authenticated", OWNER, `UPDATE activities SET description = '' WHERE id = $1`, [id(300)])
    expect((await db.query(`SELECT 1 FROM stop_notes WHERE activity_id = $1`, [id(300)])).rows).toEqual([])
  })

  it("the plan's own note works the same way", async () => {
    await as("authenticated", OWNER, `UPDATE itineraries SET description = 'gate code 9090' WHERE id = $1`, [PRIVATE_PLAN])
    const [row] = await as<{ description: string | null }>("anon", null, `SELECT description FROM itineraries WHERE id = $1`, [PRIVATE_PLAN])
    expect(row.description).toBeNull()
    expect((await db.query<{ note: string }>(`SELECT note FROM plan_notes WHERE itinerary_id = $1`, [PRIVATE_PLAN])).rows[0].note).toBe("gate code 9090")
  })

  it("deleting a stop deletes its note", async () => {
    await as("authenticated", OWNER, `INSERT INTO activities (id, itinerary_id, title, description) VALUES ($1, $2, 'x', 'y')`, [id(301), PUBLIC_PLAN])
    await as("authenticated", OWNER, `DELETE FROM activities WHERE id = $1`, [id(301)])
    expect((await db.query(`SELECT 1 FROM stop_notes WHERE activity_id = $1`, [id(301)])).rows).toEqual([])
  })

  it("the owner reads and edits notes directly; a stranger cannot write one", async () => {
    expect(await as("authenticated", OWNER, `SELECT note FROM stop_notes WHERE itinerary_id = $1`, [PUBLIC_PLAN])).toHaveLength(2)
    await expect(
      as("authenticated", STRANGER, `INSERT INTO stop_notes (activity_id, itinerary_id, note) VALUES ($1, $2, 'x')`, [id(201), PUBLIC_PLAN]),
    ).rejects.toThrow(/row-level security/)
  })
})
