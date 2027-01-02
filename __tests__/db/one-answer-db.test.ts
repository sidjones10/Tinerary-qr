import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/**
 * Story 120 (migration 151), on the real functions: a guest's answer becomes
 * the account's, a co-host who takes up an invite is in, the "same name" note
 * covers a guest and an account, and the weekly count.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [OWNER, MAYA, NEWBIE, ADMIN, TESTER] = [1, 2, 3, 4, 5].map(id)
const [PLAN, OTHER_PLAN, NEWBIES_PLAN] = [100, 101, 102].map(id)
const [SHARE, OTHER_SHARE, NEWBIES_SHARE] = ["3f0c9a1b2c3d4e5f60718293a4b5c6d7", "4f0c9a1b2c3d4e5f60718293a4b5c6d7", "5f0c9a1b2c3d4e5f60718293a4b5c6d7"]
const [DEVICE, OTHER_DEVICE] = [id(60), id(61)]

const LIVE = `
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS end_date timestamptz, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE activities ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS day text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE itinerary_invitations ALTER COLUMN inviter_id SET NOT NULL;
ALTER TABLE expenses ADD COLUMN split_type text;
ALTER TABLE expense_splits ADD COLUMN paid_at timestamptz, ADD COLUMN updated_at timestamptz, ADD UNIQUE (expense_id, user_id);
ALTER TABLE expense_payments ADD COLUMN created_by uuid;
CREATE FUNCTION trip_expense_settle(uuid, uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid,
  via_share_link boolean, created_at timestamptz not null default now(), CONSTRAINT growth_events_event_type_check CHECK (true));
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint) LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
CREATE FUNCTION touch_invitation_answer() RETURNS trigger LANGUAGE plpgsql AS $$
begin if new.status is distinct from old.status then new.updated_at := now(); end if; return new; end $$;
CREATE TRIGGER itinerary_invitations_touch_answer BEFORE UPDATE ON itinerary_invitations FOR EACH ROW EXECUTE FUNCTION touch_invitation_answer();
`
const FILES = ["098_home_plans", "123_stop_addresses", "130_private_notes", "132_on_the_plan", "142_group_chat_taps", "145_cohosts", "146_cohost_names", "147_extras_for_the_group", "151_one_answer", "153_answer_only"]

let base: PGlite
let db: PGlite

async function as<T = Record<string, any>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
const value = async <T>(who: string | null, sql: string, params: unknown[] = []) => (await as<{ v: T }>(who, `SELECT ${sql} AS v`, params))[0].v
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Record<string, any>>(sql, params)).rows

/** A guest's answer, given `days` ago. */
async function guest(name: string, response: string, days = 5, plan = PLAN, share = SHARE, device = DEVICE) {
  await as(null, `SELECT * FROM guest_rsvp_respond($1, $2, $3, $4, $5)`, [plan, device, name, response, share])
  await db.query(`UPDATE guest_rsvps SET created_at = now() - make_interval(days => $3), updated_at = now() - make_interval(days => $3) WHERE itinerary_id = $1 AND guest_token = $2`, [plan, device, days])
}
/** The account's own answer, given `days` ago. */
async function account(who: string, response: string, days: number) {
  await as(who, `SELECT rsvp_to_event($1, $2, NULL, 1, $3)`, [PLAN, response, SHARE])
  await db.query(`UPDATE itinerary_invitations SET updated_at = now() - make_interval(days => $2) WHERE invitee_id = $1`, [who, days])
}
const settle = (who: string, device: string | null = DEVICE) => value<number>(who, "my_answers_settle($1)", [device])
const invite = (email = "new@x.test") => value<string>(OWNER, "cohost_invite($1, $2)", [PLAN, email])
const answers = () => as(OWNER, `SELECT kind, first_name, response, held, possible_duplicate, round(extract(epoch FROM now() - answered_at) / 86400)::int AS days FROM trip_answers($1)`, [PLAN])
const mine = (who: string, plan = PLAN) =>
  rows(`SELECT status, held, joined_via, round(extract(epoch FROM now() - created_at) / 86400)::int AS created, round(extract(epoch FROM now() - updated_at) / 86400)::int AS answered FROM itinerary_invitations WHERE invitee_id = $1 AND itinerary_id = $2`, [who, plan])
const guests = () => rows(`SELECT first_name FROM guest_rsvps ORDER BY first_name`)
const adoptedCount = async (all = false) =>
  Number((await as(ADMIN, `SELECT value FROM admin_metrics('-infinity', 'infinity', $1) WHERE metric = 'guest_answers_adopted'`, [all]))[0]?.value)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(`INSERT INTO profiles (id, name, username) VALUES ($1, 'sid', 'sid'), ($2, 'Maya Reyes', 'mayar'), ($3, NULL, 'user_83'), ($4, 'boss', 'boss'), ($5, 'TEST', 'qa')`, [OWNER, MAYA, NEWBIE, ADMIN, TESTER])
  await db.exec(LIVE)
  await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, 'new@x.test', now()), ($2, 'maya@x.test', now())`, [NEWBIE, MAYA])
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, show_on_discover) VALUES ($1, $4, 'TEST lake weekend', true), ($2, $4, 'TEST dinner', false), ($3, $5, 'TEST mine', true)`,
    [PLAN, OTHER_PLAN, NEWBIES_PLAN, OWNER, NEWBIE],
  )
  await db.query(`INSERT INTO trip_addresses VALUES ($1, $2, 'share'), ($3, $4, 'share'), ($5, $6, 'share')`, [SHARE, PLAN, OTHER_SHARE, OTHER_PLAN, NEWBIES_SHARE, NEWBIES_PLAN])
  for (const file of FILES) {
    const path = `supabase/migrations/${file}.sql`
    if (existsSync(path)) await db.exec(readFileSync(path, "utf8"))
  }
  base = db
}, 30_000)
beforeEach(async () => {
  db = (await base.clone()) as PGlite
})
afterEach(() => db.close())

describe("a guest's answer becomes the account's", () => {
  it("one row, the same answer, the time it was given, and the name they typed", async () => {
    await guest("Priya", "going", 5)
    expect(await settle(NEWBIE)).toBe(1)
    expect(await answers()).toEqual([{ kind: "account", first_name: "Priya", response: "going", held: false, possible_duplicate: false, days: 5 }])
    expect(await mine(NEWBIE)).toEqual([{ status: "accepted", held: false, joined_via: "share_link", created: 5, answered: 5 }])
    expect(await guests()).toEqual([])
    // In, on the plan, and asked nothing.
    expect(await as(NEWBIE, `SELECT first_name, response, is_you FROM trip_whos_in($1)`, [PLAN])).toEqual([{ first_name: "Priya", response: "going", is_you: true }])
    expect(await value(NEWBIE, "plan_role($1)", [PLAN])).toBe("group")
    expect(await value(NEWBIE, "trip_is_going($1, $2)", [PLAN, NEWBIE])).toBe(true)
    expect((await as(OWNER, `SELECT going_names FROM home_plans() WHERE id = $1`, [PLAN]))[0].going_names).toEqual(["Priya"])
    // The guest's row is kept as it was given; the name never reaches the profile.
    expect(await rows(`SELECT first_name, response, user_id FROM guest_rsvps_adopted`)).toEqual([{ first_name: "Priya", response: "going", user_id: NEWBIE }])
    expect((await rows(`SELECT name FROM profiles WHERE id = $1`, [NEWBIE]))[0].name).toBeNull()
    // Again: nothing left to do.
    expect(await settle(NEWBIE)).toBe(0)
    expect(await answers()).toHaveLength(1)
  })

  it.each([["maybe", "tentative"], ["no", "declined"]])("%s stays %s and isn't on the attendee list", async (said, status) => {
    await guest("Priya", said)
    await settle(NEWBIE)
    expect(await mine(NEWBIE)).toMatchObject([{ status, answered: 5 }])
    expect(await rows(`SELECT 1 FROM itinerary_attendees`)).toEqual([])
  })

  it("every plan this device answered, and no other device's", async () => {
    await guest("Priya", "going")
    await guest("Priya", "maybe", 3, OTHER_PLAN, OTHER_SHARE)
    await guest("Dev", "going", 2, PLAN, SHARE, OTHER_DEVICE)
    expect(await settle(NEWBIE)).toBe(2)
    expect(await mine(NEWBIE, OTHER_PLAN)).toMatchObject([{ status: "tentative", answered: 3 }])
    expect(await guests()).toEqual([{ first_name: "Dev" }])
  })

  it("both answered: the newer one stands, whichever it was", async () => {
    await account(MAYA, "accepted", 9)
    await guest("Maya", "no", 5)
    await settle(MAYA)
    expect(await mine(MAYA)).toMatchObject([{ status: "declined", answered: 5 }])
    expect(await rows(`SELECT 1 FROM itinerary_attendees`)).toEqual([])

    await account(NEWBIE, "accepted", 1)
    await guest("Priya", "maybe", 5)
    await settle(NEWBIE)
    expect(await mine(NEWBIE)).toMatchObject([{ status: "accepted", answered: 1 }])
    expect(await guests()).toEqual([])
  })

  it("an invitation waiting for an answer gets it, with its time", async () => {
    await as(OWNER, `INSERT INTO itinerary_invitations (itinerary_id, inviter_id, invitee_id, status) VALUES ($1, $2, $3, 'pending')`, [PLAN, OWNER, MAYA])
    await guest("Maya", "going", 5)
    await settle(MAYA)
    expect(await mine(MAYA)).toMatchObject([{ status: "accepted", answered: 5, joined_via: "owner" }])
  })

  it("an answer waiting for the owner's ok still waits; one they said ok to doesn't", async () => {
    await value(OWNER, "trip_set_ask_first($1, true)", [PLAN])
    await guest("Priya", "going")
    await guest("Maya", "going", 5, PLAN, SHARE, OTHER_DEVICE)
    const [{ id: maya }] = await rows(`SELECT id FROM guest_rsvps WHERE first_name = 'Maya'`)
    await value(OWNER, "trip_answer_approve('guest', $1)", [maya])
    await settle(NEWBIE)
    await settle(MAYA, OTHER_DEVICE)
    expect(await value(NEWBIE, "plan_role($1)", [PLAN])).toBe("visitor")
    expect(await value(MAYA, "plan_role($1)", [PLAN])).toBe("group")
  })

  it("leaves alone: a friend's answer on the owner's phone, an account the owner removed, and answers that never counted", async () => {
    await guest("friend", "going", 5, NEWBIES_PLAN, NEWBIES_SHARE)
    expect(await settle(NEWBIE)).toBe(0)
    expect(await guests()).toEqual([{ first_name: "friend" }])

    await account(MAYA, "accepted", 9)
    const [{ id: gone }] = await rows(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1`, [MAYA])
    await value(OWNER, "trip_answer_remove('account', $1)", [gone])
    await guest("Maya", "going", 5, PLAN, SHARE, OTHER_DEVICE)
    expect(await settle(MAYA, OTHER_DEVICE)).toBe(0)
    expect(await value(MAYA, "plan_role($1)", [PLAN])).toBe("visitor")

    await db.query(`UPDATE guest_rsvps SET joined_via = NULL WHERE itinerary_id = $1`, [PLAN])
    expect(await settle(NEWBIE, OTHER_DEVICE)).toBe(0)
  })

  it("an answer from before share links were needed keeps counting on an unlisted plan", async () => {
    await guest("Priya", "going", 40, OTHER_PLAN, OTHER_SHARE)
    await db.query(`UPDATE guest_rsvps SET joined_via = NULL`)
    await settle(NEWBIE)
    expect(await mine(NEWBIE, OTHER_PLAN)).toMatchObject([{ status: "accepted", joined_via: null }])
    expect(await value(NEWBIE, "plan_role($1)", [OTHER_PLAN])).toBe("group")
  })

  it("an expense the guest paid is the account's, share and all", async () => {
    await guest("Priya", "going")
    const [{ id: priya }] = await rows(`SELECT id FROM guest_rsvps`)
    await db.query(`INSERT INTO expenses (id, itinerary_id, user_id, title, amount, paid_by_guest, paid_by_guest_name, guest_share) VALUES ($1, $2, $3, 'tacos', 30, $4, 'Priya', 10)`, [id(300), PLAN, OWNER, priya])
    await db.query(`INSERT INTO expense_splits (expense_id, user_id, amount, is_paid) VALUES ($1, $2, 20, false)`, [id(300), OWNER])
    await db.query(`INSERT INTO expense_payments (itinerary_id, from_user, to_guest, amount) VALUES ($1, $2, $3, 20)`, [PLAN, OWNER, priya])
    await settle(NEWBIE)
    expect(await rows(`SELECT paid_by_user_id, paid_by_guest, guest_share FROM expenses`)).toEqual([{ paid_by_user_id: NEWBIE, paid_by_guest: null, guest_share: null }])
    expect((await rows(`SELECT user_id, amount::int AS amount, is_paid FROM expense_splits ORDER BY amount`))).toEqual([{ user_id: NEWBIE, amount: 10, is_paid: true }, { user_id: OWNER, amount: 20, is_paid: false }])
    expect(await rows(`SELECT to_user, to_guest FROM expense_payments`)).toEqual([{ to_user: NEWBIE, to_guest: null }])
  })

  it("nobody signed out can do it, and nobody can read or call the parts", async () => {
    await guest("Priya", "going")
    await expect(settle(null as never)).rejects.toThrow(/permission denied/)
    await expect(value(MAYA, "adopt_guest_answers($1, $2)", [NEWBIE, DEVICE])).rejects.toThrow(/permission denied/)
    await expect(value(MAYA, "cohost_is_in($1, $2, now())", [PLAN, MAYA])).rejects.toThrow(/permission denied/)
    await expect(as(MAYA, `SELECT * FROM guest_rsvps_adopted`)).rejects.toThrow(/permission denied/)
    expect(await settle(NEWBIE, null)).toBe(0)
    expect(await guests()).toHaveLength(1)
  })
})

describe("a co-host who takes up an invite", () => {
  it("is in as of then, once, and isn't asked", async () => {
    await invite()
    expect(await settle(NEWBIE, null)).toBe(1)
    expect(await mine(NEWBIE)).toEqual([{ status: "accepted", held: false, joined_via: "owner", created: 0, answered: 0 }])
    expect(await as(NEWBIE, `SELECT response, is_you FROM trip_whos_in($1)`, [PLAN])).toEqual([{ response: "going", is_you: true }])
    expect((await as(NEWBIE, `SELECT my_answer, cohost FROM home_plans() WHERE id = $1`, [PLAN]))[0]).toEqual({ my_answer: "going", cohost: true })
    expect(await answers()).toHaveLength(1)
  })

  it("answered as a guest first: that answer and its time stay", async () => {
    await invite()
    await guest("Priya", "maybe", 5)
    expect(await settle(NEWBIE)).toBe(2)
    expect(await answers()).toMatchObject([{ kind: "account", first_name: "Priya", response: "maybe", days: 5 }])
    expect((await value<any>(NEWBIE, "plan_access($1)", [PLAN])).cohost).toBe(true)
  })

  it("answered with their account first: that stays, even a can't", async () => {
    await account(MAYA, "declined", 7)
    await invite("maya@x.test")
    await settle(MAYA, null)
    expect(await mine(MAYA)).toMatchObject([{ status: "declined", answered: 7 }])
  })

  it("the way the site called it before still works", async () => {
    await invite()
    expect(await value(NEWBIE, "cohost_invites_claim()")).toBe(1)
    expect(await mine(NEWBIE)).toMatchObject([{ status: "accepted" }])
  })

  it("taken off the plan before being asked to co-host: back in. After: that stands", async () => {
    await account(MAYA, "declined", 7)
    await db.query(`UPDATE itinerary_invitations SET removed_at = now() - interval '1 day'`)
    await invite("maya@x.test")
    await settle(MAYA, null)
    expect(await mine(MAYA)).toMatchObject([{ status: "accepted", answered: 0 }])

    await account(NEWBIE, "accepted", 7)
    await invite()
    await db.query(`UPDATE itinerary_invitations SET removed_at = now() + interval '1 second' WHERE invitee_id = $1`, [NEWBIE])
    await settle(NEWBIE, null)
    expect((await rows(`SELECT removed_at FROM itinerary_invitations WHERE invitee_id = $1`, [NEWBIE]))[0].removed_at).not.toBeNull()
  })
})

describe("the owner's same name note", () => {
  const marks = async () => Object.fromEntries((await answers()).map((a) => [`${a.kind} ${a.first_name}`, a.possible_duplicate]))

  it("marks a guest and an account with the same first name, whatever the capitals or surname", async () => {
    await account(MAYA, "accepted", 3)
    await guest(" maya  R", "going", 2, PLAN, SHARE, OTHER_DEVICE)
    await guest("Dev", "going", 1)
    expect(await marks()).toEqual({ "account Maya": true, "guest maya R": true, "guest Dev": false })
  })

  it("two guests need the whole name; two accounts, or people with no name, are never marked", async () => {
    await db.query(`UPDATE profiles SET name = NULL, username = NULL WHERE id = $1`, [NEWBIE])
    await db.query(`UPDATE profiles SET name = 'maya' WHERE id = $1`, [TESTER])
    for (const who of [MAYA, TESTER, NEWBIE]) await account(who, "accepted", 3)
    await guest("someone", "going", 2)
    await guest("Dev K", "going", 2, PLAN, SHARE, OTHER_DEVICE)
    await guest("Dev R", "going", 2, PLAN, SHARE, id(62))
    expect(Object.values(await marks()).some(Boolean)).toBe(false)
  })
})

describe("the weekly number", () => {
  it("counts each answer taken over, once, leaving test accounts out", async () => {
    await guest("Priya", "going")
    await guest("Priya", "maybe", 3, OTHER_PLAN, OTHER_SHARE)
    await guest("qa", "going", 1, PLAN, SHARE, OTHER_DEVICE)
    expect(await adoptedCount()).toBe(0)
    await settle(NEWBIE)
    await settle(NEWBIE)
    await settle(TESTER, OTHER_DEVICE)
    expect(await adoptedCount()).toBe(2)
    expect(await adoptedCount(true)).toBe(3)
  })
})

describe("removing a co-host's answer (migration 153)", () => {
  /** A co-host by email who signed in, so is in. Returns their answer's id. */
  async function cohost() {
    await invite()
    await settle(NEWBIE, null)
    return (await rows(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1`, [NEWBIE]))[0].id as string
  }
  const remove = (answer: string) => value<boolean>(OWNER, "trip_answer_remove('account', $1)", [answer])
  const listed = async () => (await value<any>(OWNER, "plan_cohosts($1)", [PLAN])).cohosts
  const isCohost = (who: string) => value<boolean>(null, "is_itinerary_cohost($1, $2)", [PLAN, who])
  const access = (who: string) => value<any>(who, "plan_access($1, NULL, $2)", [PLAN, SHARE])

  it("takes the answer and leaves the co-host, and the owner's list says so", async () => {
    const answer = await cohost()
    expect(await listed()).toMatchObject([{ user_id: NEWBIE, no_answer: false }])
    expect(await remove(answer)).toBe(true)
    expect(await answers()).toEqual([])
    expect(await listed()).toMatchObject([{ user_id: NEWBIE, no_answer: true }])
    expect(await isCohost(NEWBIE)).toBe(true)
    expect(await access(NEWBIE)).toMatchObject({ role: "group", cohost: true, can_answer: true })
    // Not in any more: on the page, in expenses, or on either home.
    expect(await as(OWNER, `SELECT * FROM trip_whos_in($1)`, [PLAN])).toEqual([])
    expect(await value(OWNER, "trip_is_going($1, $2)", [PLAN, NEWBIE])).toBe(false)
    expect((await as(OWNER, `SELECT going_count FROM home_plans() WHERE id = $1`, [PLAN]))[0].going_count).toBe(0)
    expect((await as(NEWBIE, `SELECT my_answer, cohost FROM home_plans() WHERE id = $1`, [PLAN]))[0]).toEqual({ my_answer: null, cohost: true })
    // The answer itself is kept, and signing in again doesn't bring it back.
    expect(await rows(`SELECT status FROM itinerary_invitations WHERE removed_at IS NOT NULL`)).toEqual([{ status: "accepted" }])
    await settle(NEWBIE, null)
    expect(await answers()).toEqual([])
  })

  it("they can answer again", async () => {
    await remove(await cohost())
    expect(await value<any>(NEWBIE, "rsvp_to_event($1, 'tentative', NULL, 1, $2)", [PLAN, SHARE])).toMatchObject({ success: true })
    expect(await answers()).toMatchObject([{ kind: "account", response: "maybe" }])
    expect(await listed()).toMatchObject([{ no_answer: false }])
  })

  it("an answer given as a guest since then is theirs; an older one isn't", async () => {
    const answer = await cohost()
    await guest("Priya", "going", 5)
    await remove(answer)
    expect(await settle(NEWBIE)).toBe(0)
    await db.query(`UPDATE guest_rsvps SET response = 'maybe', updated_at = now() + interval '1 second'`)
    expect(await settle(NEWBIE)).toBe(1)
    expect(await answers()).toMatchObject([{ kind: "account", response: "maybe" }])
  })

  it("the answer and then the co-hosting: off the plan", async () => {
    await remove(await cohost())
    expect(await value(OWNER, "cohost_remove($1, $2)", [PLAN, NEWBIE])).toBe(true)
    expect(await access(NEWBIE)).toMatchObject({ role: "visitor", cohost: false, can_answer: false })
    expect(await rows(`SELECT 1 FROM itinerary_attendees`)).toEqual([])
  })

  it("a co-host picked from the plan keeps it too", async () => {
    await account(MAYA, "accepted", 3)
    await value(OWNER, "cohost_add($1, $2)", [PLAN, MAYA])
    const [{ id: answer }] = await rows(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1`, [MAYA])
    await remove(answer)
    expect(await isCohost(MAYA)).toBe(true)
    expect(await listed()).toMatchObject([{ first_name: "Maya", no_answer: true }])
  })

  it("anyone else is still taken off the plan, and it leaves their home", async () => {
    await account(MAYA, "accepted", 3)
    const [{ id: answer }] = await rows(`SELECT id FROM itinerary_invitations WHERE invitee_id = $1`, [MAYA])
    await remove(answer)
    expect(await access(MAYA)).toMatchObject({ role: "visitor", can_answer: false })
    expect(await value<any>(MAYA, "rsvp_to_event($1, 'accepted', NULL, 1, $2)", [PLAN, SHARE])).toMatchObject({ success: false, error: "Removed" })
    expect(await as(MAYA, `SELECT id FROM home_plans()`)).toEqual([])
    expect((await as(OWNER, `SELECT going_count FROM home_plans() WHERE id = $1`, [PLAN]))[0].going_count).toBe(0)
  })
})
