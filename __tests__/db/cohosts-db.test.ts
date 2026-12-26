import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/**
 * Story 118, part 1 (migration 145), on the real functions and as the roles
 * the API uses: a co-host adds, changes and reorders stops and deletes their
 * own. Everything else stays the owner's.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [OWNER, MAYA, JORDAN, STRANGER, NEWBIE] = [1, 2, 3, 4, 5].map(id)
const PLAN = id(100)
const HOUSE = id(200)
const SHARE = "3f0c9a1b2c3d4e5f60718293a4b5c6d7"
const DEVICE = id(60)

/** The rest of the tables and rules co-hosts touch, as they are live. */
const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz;
ALTER TABLE activities ADD COLUMN start_time timestamptz, ADD COLUMN day text, ADD COLUMN cost numeric, ADD COLUMN image_url text;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
ALTER TABLE itinerary_attendees ADD CONSTRAINT role_check CHECK (role IN ('owner', 'admin', 'member'));
CREATE POLICY "Owners and cohosts can update itineraries" ON itineraries FOR UPDATE USING (user_id = auth.uid() OR is_itinerary_cohost(id, auth.uid())) WITH CHECK (user_id = auth.uid() OR is_itinerary_cohost(id, auth.uid()));
CREATE POLICY "Cohosts can view" ON itineraries FOR SELECT USING (is_itinerary_cohost(id, auth.uid()));
CREATE POLICY "Cohosts can view activities" ON activities FOR SELECT USING (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can insert activities" ON activities FOR INSERT WITH CHECK (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can update activities" ON activities FOR UPDATE USING (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can delete activities" ON activities FOR DELETE USING (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE POLICY "Owners and cohosts can add attendees" ON itinerary_attendees FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_id AND (i.user_id = auth.uid() OR is_itinerary_cohost(i.id, auth.uid()))));
GRANT INSERT ON itinerary_attendees TO authenticated;
`

let db: PGlite

async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    const { rows, affectedRows } = await db.query<T>(sql, params)
    return { rows, n: affectedRows ?? 0 }
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
const value = async <T>(who: string | null, sql: string, params: unknown[] = []) =>
  (await as<{ v: T }>(who, `SELECT ${sql} AS v`, params)).rows[0].v
const row = async <T = Record<string, any>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]
const refused = /row-level security|permission denied|only the owner/

const addStop = (who: string, title: string, n: number) =>
  as(who, `INSERT INTO activities (id, itinerary_id, user_id, title, description, location, order_index) VALUES ($1, $2, $3, $4, 'bring cash', '9 Pine St, Austin, TX', 1)`, [id(n), PLAN, who, title])
const cohosts = (who: string | null) => value<any>(who, "plan_cohosts($1)", [PLAN])
const role = (who: string | null) => value<string>(who, "plan_role($1)", [PLAN])

const apply = async () => {
  if (existsSync("supabase/migrations/145_cohosts.sql")) await db.exec(readFileSync("supabase/migrations/145_cohosts.sql", "utf8"))
}

beforeEach(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'maya'), ($3, 'jordan'), ($4, 'rando'), ($5, 'new')`, [OWNER, MAYA, JORDAN, STRANGER, NEWBIE])
  await db.exec(LIVE)
  await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, 'sid@x.test', now()), ($2, 'maya@x.test', now()), ($3, 'jordan@x.test', now()), ($4, 'rando@x.test', now()), ($5, 'New@x.test', now())`, [OWNER, MAYA, JORDAN, STRANGER, NEWBIE])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'TEST lake weekend', true)`, [PLAN, OWNER])
  await db.query(`INSERT INTO trip_addresses VALUES ($1, $2, 'share')`, [SHARE, PLAN])
  await db.query(`INSERT INTO activities (id, itinerary_id, user_id, title, order_index) VALUES ($1, $2, $3, 'the house', 0)`, [HOUSE, PLAN, OWNER])
  for (const file of ["123_stop_addresses", "130_private_notes", "132_on_the_plan"]) await db.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"))
  // maya and jordan answered from the share link; so did a guest with just a first name.
  for (const who of [MAYA, JORDAN]) await as(who, `SELECT rsvp_to_event($1, 'accepted', NULL, 1, $2)`, [PLAN, SHARE])
  await as(null, `SELECT * FROM guest_rsvp_respond($1, $2, 'priya', 'going', $3)`, [PLAN, DEVICE, SHARE])
})

const start = async () => {
  await apply()
  expect(await value(OWNER, "cohost_add($1, $2)", [PLAN, MAYA])).toBe(true)
}

describe("before", () => {
  it("a co-host was a second owner: dates, public or private, and any stop", async () => {
    await db.query(`UPDATE itinerary_attendees SET role = 'admin' WHERE user_id = $1`, [MAYA])
    expect(await role(MAYA)).toBe("owner")
    expect((await as(MAYA, `UPDATE itineraries SET is_public = false WHERE id = $1`, [PLAN])).n).toBe(1)
    expect((await as(MAYA, `DELETE FROM activities WHERE id = $1`, [HOUSE])).n).toBe(1)
  })
})

describe("picking co-hosts", () => {
  it("the owner sees people with an account; the first-name guest is not among them", async () => {
    await apply()
    const list = await cohosts(OWNER)
    expect(list.people.map((p: any) => p.first_name)).toEqual(["jordan", "maya"])
    expect(list.cohosts).toEqual([])
    for (const who of [MAYA, STRANGER]) expect(await cohosts(who)).toBeNull()
  })

  it("only the owner picks, and only from people on the plan", async () => {
    await apply()
    expect(await value(MAYA, "cohost_add($1, $2)", [PLAN, MAYA])).toBe(false)
    expect(await value(OWNER, "cohost_add($1, $2)", [PLAN, STRANGER])).toBe(false)
    expect(await value(OWNER, "cohost_add($1, $2)", [PLAN, MAYA])).toBe(true)
    expect((await cohosts(OWNER)).cohosts.map((c: any) => c.first_name)).toEqual(["maya"])
    // A co-host can't pick another, or put someone on the plan.
    expect(await value(MAYA, "cohost_add($1, $2)", [PLAN, JORDAN])).toBe(false)
    await expect(as(MAYA, `INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'admin')`, [PLAN, STRANGER])).rejects.toThrow(refused)
  })

  it("by email: waits, then takes effect when that address signs in", async () => {
    await apply()
    const invite = await value<string>(OWNER, "cohost_invite($1, ' NEW@x.test ')", [PLAN])
    expect(await value(OWNER, "cohost_invite($1, 'new@x.test')", [PLAN])).toBe(invite)
    expect((await cohosts(OWNER)).waiting).toEqual([{ id: invite, email: "new@x.test" }])
    expect(await value(STRANGER, "cohost_invites_claim()")).toBe(0)
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(1)
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(0)
    expect((await cohosts(OWNER)).waiting).toEqual([])
    expect((await addStop(NEWBIE, "kayaks", 300)).n).toBe(1)
    // Not counted as coming until they say so.
    const names = (await as<{ first_name: string }>(OWNER, `SELECT first_name FROM trip_whos_in($1)`, [PLAN])).rows.map((r) => r.first_name)
    expect(names.sort()).toEqual(["jordan", "maya", "priya"])
  })

  it("an address nobody has shown is theirs claims nothing", async () => {
    await apply()
    await value(OWNER, "cohost_invite($1, 'new@x.test')", [PLAN])
    await db.query(`UPDATE auth.users SET raw_app_meta_data = '{"email_unverified": true}' WHERE id = $1`, [NEWBIE])
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(0)
    await db.query(`UPDATE auth.users SET raw_app_meta_data = '{}', email_confirmed_at = NULL WHERE id = $1`, [NEWBIE])
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(0)
  })

  it("the owner can take a waiting email back; nobody else can add or read one", async () => {
    await apply()
    const invite = await value<string>(OWNER, "cohost_invite($1, 'new@x.test')", [PLAN])
    expect(await value(MAYA, "cohost_invite_cancel($1)", [invite])).toBe(false)
    await expect(value(MAYA, "cohost_invite($1, 'x@x.test')", [PLAN])).rejects.toThrow(refused)
    await expect(as(MAYA, `SELECT * FROM cohost_invites`)).rejects.toThrow(refused)
    expect(await value(OWNER, "cohost_invite_cancel($1)", [invite])).toBe(true)
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(0)
  })

  it("refuses the owner's own address and things that aren't addresses", async () => {
    await apply()
    await expect(value(OWNER, "cohost_invite($1, 'sid@x.test')", [PLAN])).rejects.toThrow(/your own/)
    await expect(value(OWNER, "cohost_invite($1, 'maya')", [PLAN])).rejects.toThrow(/not an email/)
  })
})

describe("what a co-host can do", () => {
  it("adds a stop, with its note and address; it is recorded as theirs", async () => {
    await start()
    expect((await addStop(MAYA, "tacos", 300)).n).toBe(1)
    expect(await row(`SELECT user_id FROM activities WHERE id = $1`, [id(300)])).toEqual({ user_id: OWNER })
    expect(await row(`SELECT added_by, edited_by FROM stop_credits WHERE activity_id = $1`, [id(300)])).toEqual({ added_by: MAYA, edited_by: null })
    expect((await row(`SELECT note FROM stop_notes WHERE activity_id = $1`, [id(300)])).note).toBe("bring cash")
  })

  it("changes and reorders the owner's stop; the change is recorded, the reorder isn't", async () => {
    await start()
    expect((await as(MAYA, `UPDATE activities SET order_index = 5 WHERE id = $1`, [HOUSE])).n).toBe(1)
    expect(await row(`SELECT * FROM stop_credits WHERE activity_id = $1`, [HOUSE])).toBeUndefined()
    await as(MAYA, `UPDATE activities SET title = 'the lake house', day = 'Day 2', cost = 900, user_id = $2, image_url = 'https://x' WHERE id = $1`, [HOUSE, MAYA])
    expect(await row(`SELECT title, day, order_index, cost, user_id, image_url FROM activities WHERE id = $1`, [HOUSE])).toEqual({
      title: "the lake house", day: "Day 2", order_index: 5, cost: null, user_id: OWNER, image_url: null,
    })
    expect((await row(`SELECT edited_by FROM stop_credits WHERE activity_id = $1`, [HOUSE])).edited_by).toBe(MAYA)
  })

  it("a changed note counts as a change", async () => {
    await start()
    await as(MAYA, `UPDATE activities SET description = 'key under the mat' WHERE id = $1`, [HOUSE])
    expect(await row(`SELECT added_by, edited_by FROM stop_credits WHERE activity_id = $1`, [HOUSE])).toEqual({ added_by: OWNER, edited_by: MAYA })
  })

  it("deletes a stop they added, not the owner's or another co-host's", async () => {
    await start()
    await value(OWNER, "cohost_add($1, $2)", [PLAN, JORDAN])
    await addStop(MAYA, "tacos", 300)
    await addStop(JORDAN, "kayaks", 301)
    for (const stop of [HOUSE, id(301)]) expect((await as(MAYA, `DELETE FROM activities WHERE id = $1`, [stop])).n).toBe(0)
    expect((await as(MAYA, `DELETE FROM activities WHERE id = $1`, [id(300)])).n).toBe(1)
    expect((await as(OWNER, `DELETE FROM activities WHERE id = $1`, [id(301)])).n).toBe(1)
  })

  it("nothing else: title, dates, public or private, deleting the plan, guests, the plan's switches", async () => {
    await start()
    expect((await as(MAYA, `UPDATE itineraries SET is_public = false, title = 'mine', start_date = now() WHERE id = $1`, [PLAN])).n).toBe(0)
    expect((await as(MAYA, `DELETE FROM itineraries WHERE id = $1`, [PLAN])).n).toBe(0)
    expect((await as(MAYA, `SELECT * FROM trip_answers($1)`, [PLAN])).rows).toEqual([])
    const guest = (await row(`SELECT id FROM guest_rsvps`)).id
    expect(await value(MAYA, "trip_answer_remove('guest', $1)", [guest])).toBe(false)
    await expect(value(MAYA, "trip_set_ask_first($1, true)", [PLAN])).rejects.toThrow(refused)
    await expect(as(MAYA, `INSERT INTO plan_notes (itinerary_id, note) VALUES ($1, 'x')`, [PLAN])).rejects.toThrow(refused)
    expect(await role(MAYA)).toBe("group")
    expect(await value(MAYA, "plan_access($1)", [PLAN])).toMatchObject({ on_plan: true, cohost: true })
    expect(await value(OWNER, "plan_access($1)", [PLAN])).toMatchObject({ role: "owner", cohost: false })
  })
})

describe("everyone else", () => {
  it("a signed-in guest, a stranger and a first-name guest can't touch a stop", async () => {
    await start()
    for (const who of [JORDAN, STRANGER]) {
      await expect(addStop(who, "nope", 300)).rejects.toThrow(refused)
      expect((await as(who, `UPDATE activities SET title = 'nope' WHERE id = $1`, [HOUSE])).n).toBe(0)
    }
    await expect(as(null, `UPDATE activities SET title = 'nope' WHERE id = $1`, [HOUSE])).rejects.toThrow(refused)
    expect(await value(JORDAN, "plan_access($1)", [PLAN])).toMatchObject({ cohost: false })
  })

  it("who added a stop is for people on the plan only", async () => {
    await start()
    await addStop(MAYA, "tacos", 300)
    expect((await as(JORDAN, `SELECT * FROM stop_credits`)).rows).toHaveLength(1)
    expect((await as(STRANGER, `SELECT * FROM stop_credits`)).rows).toEqual([])
    await expect(as(null, `SELECT * FROM stop_credits`)).rejects.toThrow(refused)
  })
})

describe("removing a co-host", () => {
  it("ends their editing at once; the stop stays and they are still a guest", async () => {
    await start()
    await addStop(MAYA, "tacos", 300)
    expect(await value(MAYA, "cohost_remove($1, $2)", [PLAN, MAYA])).toBe(false)
    expect(await value(OWNER, "cohost_remove($1, $2)", [PLAN, MAYA])).toBe(true)
    expect((await as(MAYA, `UPDATE activities SET title = 'nope' WHERE id = $1`, [id(300)])).n).toBe(0)
    expect((await as(MAYA, `DELETE FROM activities WHERE id = $1`, [id(300)])).n).toBe(0)
    await expect(addStop(MAYA, "more", 302)).rejects.toThrow(refused)
    expect((await row(`SELECT title FROM activities WHERE id = $1`, [id(300)])).title).toBe("tacos")
    expect(await role(MAYA)).toBe("group")
    expect((await cohosts(OWNER)).people.map((p: any) => p.first_name)).toEqual(["jordan", "maya"])
  })

  it("someone picked by email who never answered is just off it", async () => {
    await apply()
    await value(OWNER, "cohost_invite($1, 'new@x.test')", [PLAN])
    await value(NEWBIE, "cohost_invites_claim()")
    expect(await value(OWNER, "cohost_remove($1, $2)", [PLAN, NEWBIE])).toBe(true)
    expect(await role(NEWBIE)).toBe("visitor")
  })

  it("taking them off the plan as a guest ends it too", async () => {
    await start()
    const answer = (await row(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1`, [MAYA])).id
    expect(await value(OWNER, "trip_answer_remove('account', $1)", [answer])).toBe(true)
    await expect(addStop(MAYA, "nope", 300)).rejects.toThrow(refused)
  })

  it("a co-host who then says they can't come still edits stops", async () => {
    await start()
    await as(MAYA, `SELECT rsvp_to_event($1, 'declined')`, [PLAN])
    expect((await addStop(MAYA, "tacos", 300)).n).toBe(1)
  })
})
