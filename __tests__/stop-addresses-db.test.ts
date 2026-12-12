/**
 * Story 63: a public plan can hide the exact address.
 * Runs migration 123 in a real Postgres (PGlite), as the roles the API uses.
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import { stopArea } from "@/lib/stop-address"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, location text,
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
-- As live: anyone reads the stops of a plan whose link works.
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
GRANT INSERT, UPDATE, DELETE ON activities TO authenticated;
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
const SHOWN_PLAN = id(102)

const HOME = "maya's place, 1418 W Magnolia Ave, San Antonio, TX 78201"
const BAR = "rosario's, 910 S Alamo St, San Antonio"

let db: PGlite

async function as<T>(role: "anon" | "authenticated", uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${role};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

const addresses = (role: "anon" | "authenticated", uid: string | null, plan: string, token: string | null = null) =>
  as<{ address: string }>(role, uid, `SELECT address FROM trip_stop_addresses($1, $2) ORDER BY address`, [plan, token]).then((r) =>
    r.map((x) => x.address),
  )

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  // Plans and stops as they are before the migration: the address sits in activities.location.
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'maya turns 30', true)`, [PUBLIC_PLAN, OWNER])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'just us', false)`, [PRIVATE_PLAN, OWNER])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'bar crawl', true)`, [SHOWN_PLAN, OWNER])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, location, order_index) VALUES ($1, $2, 'dinner', $3, 0)`, [id(200), PUBLIC_PLAN, HOME])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, location, order_index) VALUES ($1, $2, 'drinks', $3, 1)`, [id(201), PUBLIC_PLAN, BAR])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, location, order_index) VALUES ($1, $2, 'park', 'Brackenridge Park', 2)`, [id(202), PUBLIC_PLAN])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, location, order_index) VALUES ($1, $2, 'dinner', $3, 0)`, [id(210), PRIVATE_PLAN, HOME])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, location, order_index) VALUES ($1, $2, 'drinks', $3, 0)`, [id(220), SHOWN_PLAN, BAR])
  // Who answered what.
  await db.query(`INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'admin')`, [PUBLIC_PLAN, COHOST])
  await db.query(`INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES ($1, $2, 'tentative')`, [PUBLIC_PLAN, FRIEND])
  await db.query(`INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES ($1, $2, 'declined')`, [PUBLIC_PLAN, CANT])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'dani', 'going')`, [PUBLIC_PLAN, GUEST_IN])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'jo', 'no')`, [PUBLIC_PLAN, GUEST_CANT])

  await db.exec(readFileSync("supabase/migrations/123_stop_addresses.sql", "utf8"))
  await db.query(`UPDATE itineraries SET show_exact_addresses = true WHERE id = $1`, [SHOWN_PLAN])
})

describe("story 63: no street address for people outside a public plan", () => {
  it("a logged-out visitor reading a public plan's stops gets no street address", async () => {
    const rows = await as<{ location: string | null }>("anon", null, `SELECT location FROM activities WHERE itinerary_id = $1 ORDER BY order_index`, [PUBLIC_PLAN])
    expect(rows.map((r) => r.location)).toEqual(["maya's place, San Antonio, TX", "rosario's, San Antonio", "Brackenridge Park"])
    expect(JSON.stringify(rows)).not.toMatch(/1418|Magnolia|910|Alamo St|78201/)
  })

  it("nobody outside the plan can read stop_addresses directly", async () => {
    await expect(as("anon", null, `SELECT * FROM stop_addresses`)).rejects.toThrow(/permission denied/)
    expect(await as("authenticated", STRANGER, `SELECT * FROM stop_addresses`)).toEqual([])
  })

  it("keeps every address exactly as typed; nothing is lost", async () => {
    const rows = await db.query<{ address: string }>(`SELECT address FROM stop_addresses ORDER BY activity_id`)
    expect(rows.rows.map((r) => r.address)).toEqual([HOME, BAR, "Brackenridge Park", HOME, BAR])
  })

  it("a stranger, logged out or signed in, gets no exact addresses on a public plan", async () => {
    expect(await addresses("anon", null, PUBLIC_PLAN)).toEqual([])
    expect(await addresses("authenticated", STRANGER, PUBLIC_PLAN)).toEqual([])
  })

  it("people who answered \"can't\" get none either", async () => {
    expect(await addresses("authenticated", CANT, PUBLIC_PLAN)).toEqual([])
    expect(await addresses("anon", null, PUBLIC_PLAN, GUEST_CANT)).toEqual([])
  })

  it("the owner, co-hosts and people who said \"i'm in\" or \"maybe\" get them", async () => {
    const all = ["Brackenridge Park", HOME, BAR].sort()
    expect(await addresses("authenticated", OWNER, PUBLIC_PLAN)).toEqual(all)
    expect(await addresses("authenticated", COHOST, PUBLIC_PLAN)).toEqual(all)
    expect(await addresses("authenticated", FRIEND, PUBLIC_PLAN)).toEqual(all)
    expect(await addresses("anon", null, PUBLIC_PLAN, GUEST_IN)).toEqual(all)
  })

  it("a private plan shows full addresses to anyone with the link", async () => {
    expect(await addresses("anon", null, PRIVATE_PLAN)).toEqual([HOME])
  })

  it("\"show exact addresses to everyone\" opens them to every visitor", async () => {
    expect(await addresses("anon", null, SHOWN_PLAN)).toEqual([BAR])
  })

  it("the owner sees and edits them directly", async () => {
    const mine = await as<{ address: string }>("authenticated", OWNER, `SELECT address FROM stop_addresses WHERE itinerary_id = $1`, [PUBLIC_PLAN])
    expect(mine).toHaveLength(3)
  })
})

describe("story 63: later writes keep the address out of the open column", () => {
  it("a new stop keeps the address in stop_addresses and the area in activities", async () => {
    await as("authenticated", OWNER, `INSERT INTO activities (id, itinerary_id, title, location) VALUES ($1, $2, 'cake', '22 Elm St, Austin, TX')`, [id(300), PUBLIC_PLAN])
    const [row] = (await db.query<{ location: string }>(`SELECT location FROM activities WHERE id = $1`, [id(300)])).rows
    expect(row.location).toBe("Austin, TX")
    const [kept] = (await db.query<{ address: string }>(`SELECT address FROM stop_addresses WHERE activity_id = $1`, [id(300)])).rows
    expect(kept.address).toBe("22 Elm St, Austin, TX")
  })

  it("writing the row back as it was read leaves the address alone", async () => {
    await as("authenticated", OWNER, `UPDATE activities SET location = location, title = 'cake!' WHERE id = $1`, [id(300)])
    const [kept] = (await db.query<{ address: string }>(`SELECT address FROM stop_addresses WHERE activity_id = $1`, [id(300)])).rows
    expect(kept.address).toBe("22 Elm St, Austin, TX")
  })

  it("changing the address replaces it; clearing it removes it", async () => {
    await as("authenticated", OWNER, `UPDATE activities SET location = '5 Oak Ln, Austin' WHERE id = $1`, [id(300)])
    expect((await db.query<{ address: string }>(`SELECT address FROM stop_addresses WHERE activity_id = $1`, [id(300)])).rows[0].address).toBe("5 Oak Ln, Austin")
    await as("authenticated", OWNER, `UPDATE activities SET location = NULL WHERE id = $1`, [id(300)])
    expect((await db.query(`SELECT 1 FROM stop_addresses WHERE activity_id = $1`, [id(300)])).rows).toEqual([])
  })

  it("deleting a stop deletes its address", async () => {
    await as("authenticated", OWNER, `DELETE FROM activities WHERE id = $1`, [id(300)])
    expect((await db.query(`SELECT 1 FROM stop_addresses WHERE activity_id = $1`, [id(300)])).rows).toEqual([])
  })

  it("a stranger cannot write an address onto someone else's stop", async () => {
    await expect(
      as("authenticated", STRANGER, `INSERT INTO stop_addresses (activity_id, itinerary_id, address) VALUES ($1, $2, 'x')`, [id(201), PUBLIC_PLAN]),
    ).rejects.toThrow(/row-level security/)
  })
})

describe("story 63: stop_area() and stopArea() are the same rule", () => {
  const CASES = [
    HOME,
    BAR,
    "Brackenridge Park",
    "Austin, TX",
    "1000 5th Ave, New York, NY",
    "Sarabeth's, Central Park South",
    "910 S Alamo",
    "22 Elm St",
    "the pearl 303 Pearl Pkwy",
    "Tokyo, Japan",
    "San Antonio, TX 78205",
    "1st Street Market",
    "",
  ]
  it.each(CASES)("%s", async (place) => {
    const [row] = (await db.query<{ area: string | null }>(`SELECT stop_area($1) AS area`, [place])).rows
    expect(row.area).toBe(stopArea(place))
    // And running it on its own answer changes nothing.
    expect(stopArea(row.area)).toBe(row.area)
  })
})
