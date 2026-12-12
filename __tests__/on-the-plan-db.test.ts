/**
 * Story 91: a first name does not unlock private details.
 *
 * Runs migrations 123, 130 and 132 in a real Postgres (PGlite), as the roles
 * the API uses. "On the plan" is the owner, someone holding the plan's share
 * link, or someone the owner added. Typing a name, answering from a readable
 * address, a guessable address or ?share=1 puts nobody on the plan.
 */
import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const MIGRATION = "supabase/migrations/132_on_the_plan.sql"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text, is_admin boolean DEFAULT false, role text);
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, description text, location text,
  is_public boolean DEFAULT true, show_on_discover boolean DEFAULT false,
  invitations_enabled boolean DEFAULT true, start_date timestamptz, currency text,
  photos_public boolean NOT NULL DEFAULT false,
  extras_photos boolean NOT NULL DEFAULT false, extras_packing boolean NOT NULL DEFAULT false,
  extras_expenses boolean NOT NULL DEFAULT false, extras_comments boolean NOT NULL DEFAULT false
);
CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid REFERENCES itineraries(id) ON DELETE CASCADE,
  user_id uuid, title text, description text, location text, order_index int
);
CREATE TABLE itinerary_attendees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, role text, joined_at timestamptz DEFAULT now(),
  UNIQUE (itinerary_id, user_id)
);
CREATE TABLE itinerary_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, inviter_id uuid, invitee_id uuid, status text,
  rsvp_note text, guest_count int DEFAULT 1, created_at timestamptz DEFAULT clock_timestamp(),
  updated_at timestamptz DEFAULT now(), expires_at timestamptz
);
CREATE TABLE guest_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid NOT NULL, guest_token uuid NOT NULL,
  first_name text NOT NULL, response text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (itinerary_id, guest_token)
);
CREATE TABLE guest_rsvps_removed (
  id uuid PRIMARY KEY, itinerary_id uuid NOT NULL, guest_token uuid NOT NULL, first_name text NOT NULL, response text NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, removed_at timestamptz NOT NULL DEFAULT now(), removed_by uuid
);
CREATE TABLE guest_rsvp_rate (key text, window_start timestamptz, hits int DEFAULT 0, PRIMARY KEY (key, window_start));
CREATE TABLE trip_addresses (address text PRIMARY KEY, itinerary_id uuid NOT NULL, kind text NOT NULL);
CREATE TABLE event_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, url text, caption text,
  day int, width int, height int, taken_at timestamptz, created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE packing_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, name text, quantity int,
  created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE packing_ticks (item_id uuid, user_id uuid);
CREATE TABLE comments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, content text,
  created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, title text, description text,
  amount numeric, currency text, date date, category text, paid_by_user_id uuid, created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE expense_splits (expense_id uuid, user_id uuid, amount numeric, is_paid boolean);
CREATE TABLE expense_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, from_user uuid, to_user uuid,
  amount numeric, created_at timestamptz DEFAULT now(), hidden_at timestamptz);

CREATE FUNCTION is_itinerary_cohost(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itinerary_attendees WHERE itinerary_id = p_itinerary_id AND user_id = p_user_id AND role IN ('admin', 'owner'))
$$;
CREATE FUNCTION itinerary_is_shareable(p_itinerary_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itineraries i WHERE i.id = p_itinerary_id AND i.is_public = true)
$$;
CREATE FUNCTION trip_first_name(p_user_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT split_part(coalesce((SELECT name FROM profiles WHERE id = p_user_id), 'someone'), ' ', 1)
$$;
CREATE FUNCTION trip_is_going(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION tidy_first_name(p_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(coalesce(p_name, ''), '\\s+', ' ', 'g'))
$$;
CREATE FUNCTION guest_rsvp_rate_take(p_key text, p_window timestamptz, p_limit integer) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
-- As live before story 91 (099, 130): typing a name made you "group".
CREATE FUNCTION trip_extras_role(p_itinerary_id uuid, p_guest_token uuid DEFAULT NULL) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  select case
    when i.user_id = auth.uid() then 'owner'
    when exists (select 1 from itinerary_attendees a where a.itinerary_id = i.id and a.user_id = auth.uid() and a.role in ('owner', 'admin')) then 'owner'
    when exists (select 1 from itinerary_invitations v where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status in ('accepted', 'tentative'))
      or (p_guest_token is not null and exists (select 1 from guest_rsvps g where g.itinerary_id = i.id and g.guest_token = p_guest_token and g.response in ('going', 'maybe')))
      then 'group'
    when itinerary_is_shareable(i.id) then 'visitor'
    else null
  end
  from itineraries i where i.id = p_itinerary_id
$$;
-- As live before story 91 (109): any visitor could answer with a first name.
CREATE FUNCTION guest_rsvp_respond(p_itinerary_id uuid, p_guest_token uuid, p_first_name text, p_response text)
RETURNS TABLE (first_name text, response text) LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES (p_itinerary_id, p_guest_token, p_first_name, p_response)
  ON CONFLICT (itinerary_id, guest_token) DO UPDATE SET response = excluded.response
  RETURNING first_name, response
$$;
-- As live before story 91 (071): any signed-in person could answer any plan.
CREATE FUNCTION rsvp_to_event(p_itinerary_id uuid, p_response text, p_note text DEFAULT NULL, p_guest_count integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES (p_itinerary_id, auth.uid(), p_response);
  SELECT jsonb_build_object('success', true)
$$;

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
-- As live (the gap story 90 flagged): attendees and invitations of a public plan readable by anyone.
ALTER TABLE itinerary_attendees ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_public ON itinerary_attendees FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_attendees.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
ALTER TABLE itinerary_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_public ON itinerary_invitations FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_invitations.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
CREATE POLICY write_any ON itinerary_invitations FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated;
GRANT SELECT ON itineraries, activities, itinerary_attendees, itinerary_invitations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON itineraries, activities, itinerary_invitations TO authenticated;
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = id(1)
const ADDED = id(2) // the owner added them
const STRANGER = id(3)
const COHOST = id(4)
const BEFORE_91 = id(5) // answered a listed plan before story 91
const MARCUS = id(6) // signed in, holds the share link

const PRIYA = id(60) // a guest who typed a made-up name on discover
const OLD_FRIEND = id(61) // a guest who answered a link-only plan before story 91
const DANI = id(62) // a guest holding the share link
const REMOVED = id(63)
const LATE = id(64) // answers while the owner asks first

const REUNION = id(100) // listed on discover
const LINK_ONLY = id(101) // not listed
const PICKS = id(102) // listed, notes shown to everyone

const REUNION_SHARE = "3f0c9a1b2c3d4e5f60718293a4b5c6d7"
const LINK_ONLY_SHARE = "aa0c9a1b2c3d4e5f60718293a4b5c6d7"

const HOME = "22 Elm St, Austin, TX"
const DOOR = "Door code 4471"
const PICKS_NOTE = "book a timed ticket. allow two hours."

let db: PGlite

async function as<T>(role: "anon" | "authenticated", uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${role};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

type Who = { role: "anon" | "authenticated"; uid: string | null; guest?: string | null; share?: string | null }
const anon = (guest: string | null = null, share: string | null = null): Who => ({ role: "anon", uid: null, guest, share })
const user = (uid: string, share: string | null = null): Who => ({ role: "authenticated", uid, share })

const details = async (w: Who, plan: string) => {
  const a = await as<{ address: string }>(w.role, w.uid, `SELECT address FROM trip_stop_addresses($1, $2, $3)`, [plan, w.guest ?? null, w.share ?? null])
  const n = await as<{ note: string }>(w.role, w.uid, `SELECT note FROM trip_notes($1, $2, $3)`, [plan, w.guest ?? null, w.share ?? null])
  return { addresses: a.map((r) => r.address), notes: n.map((r) => r.note).sort() }
}
const names = async (w: Who, plan: string) =>
  (await as<{ first_name: string; is_you: boolean }>(w.role, w.uid, `SELECT first_name, is_you FROM trip_whos_in($1, $2, $3)`, [plan, w.guest ?? null, w.share ?? null])).map(
    (r) => r.first_name,
  )
const access = async (w: Who, plan: string) =>
  (await as<{ a: { role: string; can_answer: boolean; held: boolean; on_plan: boolean } }>(w.role, w.uid, `SELECT plan_access($1, $2, $3) AS a`, [plan, w.guest ?? null, w.share ?? null]))[0].a
const extras = async (w: Who, plan: string) =>
  (await as<{ x: Record<string, unknown> }>(w.role, w.uid, `SELECT trip_extras($1, $2, $3) AS x`, [plan, w.guest ?? null, w.share ?? null]))[0].x
const guestAnswer = (guest: string, plan: string, name: string, share: string | null = null) =>
  as("anon", null, `SELECT * FROM guest_rsvp_respond($1, $2, $3, 'going', $4)`, [plan, guest, name, share])
const accountAnswer = async (uid: string, plan: string, share: string | null = null) =>
  (await as<{ r: { success: boolean; error?: string } }>("authenticated", uid, `SELECT rsvp_to_event($1, 'accepted', NULL, 1, $2) AS r`, [plan, share]))[0].r

const EVERYTHING = { addresses: [HOME], notes: [DOOR] }
const NOTHING = { addresses: [], notes: [] }

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.query(`INSERT INTO profiles (id, name) VALUES ($1, 'sid'), ($2, 'aunt linda'), ($3, 'marcus'), ($4, 'theo')`, [OWNER, ADDED, MARCUS, BEFORE_91])
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, show_on_discover, extras_photos, photos_public, extras_packing) VALUES ($1, $2, 'family reunion', true, true, true, true)`,
    [REUNION, OWNER],
  )
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'just us', false)`, [LINK_ONLY, OWNER])
  await db.query(`INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $2, 'mont saint-michel', true)`, [PICKS, OWNER])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, location) VALUES ($1, $2, 'the house', $3, $4)`, [id(200), REUNION, DOOR, HOME])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description, location) VALUES ($1, $2, 'the house', $3, $4)`, [id(210), LINK_ONLY, DOOR, HOME])
  await db.query(`INSERT INTO activities (id, itinerary_id, title, description) VALUES ($1, $2, 'abbey', $3)`, [id(220), PICKS, PICKS_NOTE])
  await db.query(`INSERT INTO event_photos (itinerary_id, user_id, url) VALUES ($1, $2, 'https://x/family.jpg')`, [REUNION, OWNER])
  await db.query(`INSERT INTO trip_addresses (address, itinerary_id, kind) VALUES ($1, $2, 'share'), ($3, $4, 'share'), ('family-reunion', $2, 'legacy')`, [
    REUNION_SHARE,
    REUNION,
    LINK_ONLY_SHARE,
    LINK_ONLY,
  ])
  await db.query(`INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'admin')`, [REUNION, COHOST])
  // Answers given before story 91.
  await db.query(`INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES ($1, $2, 'accepted')`, [REUNION, BEFORE_91])
  await db.query(`INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'member')`, [REUNION, BEFORE_91])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'priya', 'going')`, [REUNION, PRIYA])
  await db.query(`INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES ($1, $2, 'jo', 'going')`, [LINK_ONLY, OLD_FRIEND])

  await db.exec(readFileSync("supabase/migrations/123_stop_addresses.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/130_private_notes.sql", "utf8"))
  await db.query(`UPDATE itineraries SET show_notes_public = true WHERE id = $1`, [PICKS])
  if (existsSync(MIGRATION)) await db.exec(readFileSync(MIGRATION, "utf8"))
})

describe("story 91: the public view (readable address, discover)", () => {
  it("a logged-out visitor gets no address, note, name or group photo", async () => {
    expect(await details(anon(), REUNION)).toEqual(NOTHING)
    expect(await names(anon(), REUNION)).toEqual([])
    const x = await extras(anon(), REUNION)
    expect(x.photos).toBeUndefined()
    expect(x.packing).toBeUndefined()
  })

  it("can't answer: no share link, no answer", async () => {
    expect((await access(anon(), REUNION)).can_answer).toBe(false)
    await expect(guestAnswer(id(70), REUNION, "made up")).rejects.toThrow(/link you were sent/)
    expect((await accountAnswer(STRANGER, REUNION)).success).toBe(false)
  })

  it("Priya's made-up name from before story 91 unlocks nothing on a listed plan", async () => {
    expect(await details(anon(PRIYA), REUNION)).toEqual(NOTHING)
    expect((await access(anon(PRIYA), REUNION)).role).toBe("visitor")
    expect(await names(anon(PRIYA), REUNION)).toEqual([])
  })

  it("a signed-in answer from before story 91 on a listed plan unlocks nothing either", async () => {
    expect(await details(user(BEFORE_91), REUNION)).toEqual(NOTHING)
  })

  it("a guessable address is not a share link", async () => {
    expect(await details(anon(null, "family-reunion"), REUNION)).toEqual(NOTHING)
    expect(await details(anon(null, LINK_ONLY_SHARE), REUNION)).toEqual(NOTHING)
  })

  it("a link-only plan opened without its share link shows the public view too", async () => {
    expect(await details(anon(), LINK_ONLY)).toEqual(NOTHING)
    expect(await details(user(STRANGER), LINK_ONLY)).toEqual(NOTHING)
  })

  it("nobody outside the plan reads its people through the API", async () => {
    expect(await as("anon", null, `SELECT * FROM itinerary_attendees WHERE itinerary_id = $1`, [REUNION])).toEqual([])
    expect(await as("authenticated", STRANGER, `SELECT * FROM itinerary_attendees WHERE itinerary_id = $1`, [REUNION])).toEqual([])
    expect(await as("authenticated", STRANGER, `SELECT * FROM itinerary_invitations WHERE itinerary_id = $1`, [REUNION])).toEqual([])
  })

  it("a signed-in stranger can't add themselves by writing an invitation", async () => {
    await as("authenticated", STRANGER, `INSERT INTO itinerary_invitations (itinerary_id, inviter_id, invitee_id, status, joined_via) VALUES ($1, $2, $3, 'accepted', 'owner')`, [
      REUNION,
      OWNER,
      STRANGER,
    ])
    expect(await details(user(STRANGER), REUNION)).toEqual(NOTHING)
  })

  it("\"show notes to everyone\" still shows the picks' notes to every visitor", async () => {
    expect((await details(anon(), PICKS)).notes).toEqual([PICKS_NOTE])
  })
})

describe("story 91: the share link", () => {
  it("shows addresses and notes straight away, before answering", async () => {
    expect(await details(anon(DANI, REUNION_SHARE), REUNION)).toEqual(EVERYTHING)
    expect(await details(user(MARCUS, REUNION_SHARE), REUNION)).toEqual(EVERYTHING)
    const a = await access(anon(DANI, REUNION_SHARE), REUNION)
    expect(a).toMatchObject({ role: "group", can_answer: true, on_plan: true })
  })

  it("lets them answer, and the answer keeps them on the plan", async () => {
    await guestAnswer(DANI, REUNION, "dani", REUNION_SHARE)
    expect(await details(anon(DANI), REUNION)).toEqual(EVERYTHING)
    expect((await accountAnswer(MARCUS, REUNION, REUNION_SHARE)).success).toBe(true)
    expect(await details(user(MARCUS), REUNION)).toEqual(EVERYTHING)
    expect(await names(user(MARCUS), REUNION)).toEqual(expect.arrayContaining(["marcus", "dani"]))
  })

  it("Priya opening the share link now is invited: she sees it all", async () => {
    expect(await details(anon(PRIYA, REUNION_SHARE), REUNION)).toEqual(EVERYTHING)
  })

  it("group photos are for people on the plan", async () => {
    expect(((await extras(anon(DANI), REUNION)).photos as unknown[]).length).toBe(1)
  })
})

describe("story 91: people the owner added", () => {
  it("see details before answering, with no link", async () => {
    await as("authenticated", OWNER, `INSERT INTO itinerary_invitations (itinerary_id, inviter_id, invitee_id, status) VALUES ($1, $2, $3, 'pending')`, [
      REUNION,
      OWNER,
      ADDED,
    ])
    expect(await details(user(ADDED), REUNION)).toEqual(EVERYTHING)
    expect((await access(user(ADDED), REUNION)).can_answer).toBe(true)
    expect((await accountAnswer(ADDED, REUNION)).success).toBe(true)
  })

  it("the owner and co-hosts always see everything", async () => {
    expect(await details(user(OWNER), REUNION)).toEqual(EVERYTHING)
    expect(await details(user(COHOST), REUNION)).toEqual(EVERYTHING)
  })

  it("a guest who answered a link-only plan before story 91 keeps their place", async () => {
    expect(await details(anon(OLD_FRIEND), LINK_ONLY)).toEqual(EVERYTHING)
  })
})

describe("story 91: the owner's list", () => {
  it("lists every answer, with the guest and account ones", async () => {
    const rows = await as<{ kind: string; first_name: string }>("authenticated", OWNER, `SELECT kind, first_name FROM trip_answers($1)`, [REUNION])
    expect(rows.map((r) => r.first_name)).toEqual(expect.arrayContaining(["priya", "dani", "marcus", "aunt"]))
    // Priya's made-up answer is kept and shown, marked as not on the plan.
    const marks = await as<{ first_name: string; counts: boolean }>("authenticated", OWNER, `SELECT first_name, counts FROM trip_answers($1)`, [REUNION])
    expect(marks.find((r) => r.first_name === "priya")?.counts).toBe(false)
    expect(marks.find((r) => r.first_name === "dani")?.counts).toBe(true)
    expect(await as("authenticated", STRANGER, `SELECT * FROM trip_answers($1)`, [REUNION])).toEqual([])
  })

  it("remove takes a guest off the plan, even with the share link, and keeps the answer", async () => {
    await guestAnswer(REMOVED, REUNION, "who", REUNION_SHARE)
    const [row] = await db.query<{ id: string }>(`SELECT id FROM guest_rsvps WHERE guest_token = $1`, [REMOVED]).then((r) => r.rows)
    const [{ ok }] = await as<{ ok: boolean }>("authenticated", OWNER, `SELECT trip_answer_remove('guest', $1) AS ok`, [row.id])
    expect(ok).toBe(true)
    expect(await details(anon(REMOVED, REUNION_SHARE), REUNION)).toEqual(NOTHING)
    await expect(guestAnswer(REMOVED, REUNION, "who", REUNION_SHARE)).rejects.toThrow()
    expect((await db.query(`SELECT * FROM guest_rsvps_removed WHERE guest_token = $1`, [REMOVED])).rows).toHaveLength(1)
  })

  it("remove takes an account off the plan and keeps the invitation", async () => {
    const [inv] = (await db.query<{ id: string }>(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1 AND itinerary_id = $2`, [MARCUS, REUNION])).rows
    await as("authenticated", OWNER, `SELECT trip_answer_remove('account', $1)`, [inv.id])
    expect(await details(user(MARCUS, REUNION_SHARE), REUNION)).toEqual(NOTHING)
    expect((await accountAnswer(MARCUS, REUNION, REUNION_SHARE)).success).toBe(false)
    expect((await db.query(`SELECT removed_at FROM itinerary_invitations WHERE id = $1`, [inv.id])).rows[0]).toMatchObject({
      removed_at: expect.any(Date),
    })
  })

  it("only the owner can remove", async () => {
    const [row] = (await db.query<{ id: string }>(`SELECT id FROM guest_rsvps WHERE guest_token = $1`, [DANI])).rows
    const [{ ok }] = await as<{ ok: boolean }>("authenticated", STRANGER, `SELECT trip_answer_remove('guest', $1) AS ok`, [row.id])
    expect(ok).toBe(false)
  })

  it("\"ask me before a new person sees details\" holds new answers until the owner says ok", async () => {
    await expect(as("authenticated", STRANGER, `SELECT trip_set_ask_first($1, true)`, [REUNION])).rejects.toThrow(/only the owner/)
    await as("authenticated", OWNER, `SELECT trip_set_ask_first($1, true)`, [REUNION])

    // The share link alone shows the public view now, with the answer bar.
    expect(await details(anon(LATE, REUNION_SHARE), REUNION)).toEqual(NOTHING)
    expect((await access(anon(LATE, REUNION_SHARE), REUNION)).can_answer).toBe(true)

    await guestAnswer(LATE, REUNION, "late", REUNION_SHARE)
    expect(await access(anon(LATE, REUNION_SHARE), REUNION)).toMatchObject({ role: "visitor", held: true })
    expect(await details(anon(LATE, REUNION_SHARE), REUNION)).toEqual(NOTHING)
    // People on the plan don't see a held name; the owner does.
    expect(await names(anon(DANI), REUNION)).not.toContain("late")
    expect(await names(user(OWNER), REUNION)).toContain("late")

    const [row] = (await db.query<{ id: string }>(`SELECT id FROM guest_rsvps WHERE guest_token = $1`, [LATE])).rows
    await as("authenticated", OWNER, `SELECT trip_answer_approve('guest', $1)`, [row.id])
    expect(await details(anon(LATE), REUNION)).toEqual(EVERYTHING)

    // Answers already given stay as they were.
    expect(await details(anon(DANI), REUNION)).toEqual(EVERYTHING)
  })
})
