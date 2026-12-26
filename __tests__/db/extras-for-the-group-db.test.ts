import { existsSync, readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import { ON_THE_PLAN_SCHEMA } from "./on-the-plan-schema"

/**
 * Story 118, part 3 (migration 147), on the real functions: who adds, changes
 * and removes expenses, comments, packing items and photos.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [OWNER, MAYA, JO, MAYBE, STRANGER, HELPER] = [1, 2, 3, 4, 5, 6].map(id)
const PLAN = id(100)
const SHARE = "3f0c9a1b2c3d4e5f60718293a4b5c6d7"
const DEVICE = id(60)

/** One function, as the migration that last wrote it has it. */
function fn(file: string, name: string) {
  const sql = readFileSync(`supabase/migrations/${file}.sql`, "utf8")
  const from = sql.indexOf(`create or replace function ${name}(`)
  if (from < 0) throw new Error(`${name} is not in ${file}`)
  return sql.slice(from, sql.indexOf("\n$$;", from) + 4)
}

const LIVE = `
ALTER TABLE itineraries ALTER COLUMN start_date TYPE date, ADD COLUMN IF NOT EXISTS end_date date, ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS date_tbd boolean, ADD COLUMN IF NOT EXISTS share_precise_location boolean,
  ADD COLUMN IF NOT EXISTS stolen_from_id uuid, ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE event_photos ADD COLUMN storage_path text, ADD COLUMN mime_type text, ADD COLUMN file_size int, ADD COLUMN updated_at timestamptz;
ALTER TABLE packing_ticks ADD PRIMARY KEY (item_id, user_id);
ALTER TABLE comments ADD COLUMN is_edited boolean DEFAULT false, ADD COLUMN edited_at timestamptz, ADD COLUMN updated_at timestamptz;
ALTER TABLE expenses ADD COLUMN split_type text;
ALTER TABLE expense_splits ADD COLUMN paid_at timestamptz, ADD COLUMN updated_at timestamptz;
ALTER TABLE expense_payments ADD COLUMN created_by uuid, ALTER COLUMN to_user SET NOT NULL;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}');
CREATE TABLE growth_events (id bigint generated always as identity primary key, event_type text, itinerary_id uuid, user_id uuid, visitor_id uuid,
  via_share_link boolean, created_at timestamptz not null default now(), CONSTRAINT growth_events_event_type_check CHECK (true));
CREATE POLICY "Owners and cohosts can insert activities" ON activities FOR INSERT WITH CHECK (is_itinerary_cohost(itinerary_id, auth.uid()));
CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
ALTER TABLE expense_splits ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON expense_splits FOR ALL USING (user_id = auth.uid());
GRANT SELECT, UPDATE ON expense_splits TO anon, authenticated;
`

let db: PGlite
/** The plan as every test finds it. */
let start: PGlite

async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${who ?? ""}'; SET ROLE ${who ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}
const value = async <T>(who: string | null, sql: string, params: unknown[] = []) => (await as<{ v: T }>(who, `SELECT ${sql} AS v`, params))[0].v

interface Extras {
  role: string
  can_post: boolean
  can_write_packing: boolean
  can_add_expense: boolean
  photos: { id: string; by: string; can_remove: boolean }[]
  packing: { id: string; name: string; ticked: boolean; can_remove: boolean }[]
  comments: { id: string; name: string; text: string; edited: boolean; can_edit: boolean; can_remove: boolean }[]
  expenses: { id: string; paid_by: string; added_by: string | null; can_edit: boolean; splits: { user_id: string; amount: number; paid: boolean }[] }[]
  payments: { id: string; from: string; to: string; amount: number; can_undo: boolean }[]
  people: { id: string; name: string; going: boolean; guest: boolean }[]
  payers?: { id: string; name: string; guest: boolean }[]
}
const extras = (who: string | null, device: string | null = null, share: string | null = null) =>
  value<Extras>(who, "trip_extras($1, $2, $3)", [PLAN, device, share])

type Share = [who: string, amount: number]
const save = (who: string | null, paidBy: string, splits: Share[], expense: string | null = null, title = "TEST tacos") =>
  value<string>(who, "trip_expense_save($1, $2, $3, $4, '2027-02-07', 'food', $5, $6)", [
    PLAN, expense, title, splits.reduce((n, s) => n + s[1], 0), paidBy, JSON.stringify(splits.map(([user_id, amount]) => ({ user_id, amount }))),
  ])
const hide = (who: string | null, expense: string) => value(who, "trip_expense_hide($1)", [expense])
const pay = (who: string, from: string, to: string, amount = 10) => value<string>(who, "trip_expense_pay($1, $2, $3, $4)", [PLAN, from, to, amount])
const comment = (who: string | null, text = "TEST hello") => value<string>(who, "trip_comment_add($1, $2)", [PLAN, text])
const edit = (who: string | null, c: string, text = "TEST changed") => value(who, "trip_comment_edit($1, $2)", [c, text])
const remove = (who: string | null, kind: string, thing: string) => value(who, "trip_extra_remove($1, $2)", [kind, thing])
const pack = (who: string | null, name = "TEST sunscreen") => value<string>(who, "trip_packing_add($1, $2)", [PLAN, name])
let shots = 0
const photo = (who: string | null) => {
  const path = `${PLAN}/${who}-${++shots}.jpg`
  return value<string>(who, "trip_photo_add($1, $2, $3)", [PLAN, path, `https://x.test/event-photos/${path}`])
}
let priya: string

const LIVE_FILES = ["123_stop_addresses", "130_private_notes", "132_on_the_plan", "142_group_chat_taps", "145_cohosts"]

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ON_THE_PLAN_SCHEMA)
  await db.query(
    `INSERT INTO profiles (id, name) VALUES ($1, 'Sid'), ($2, 'Maya Reyes'), ($3, 'Jo'), ($4, 'Mo'), ($5, 'rando'), ($6, 'Hal')`,
    [OWNER, MAYA, JO, MAYBE, STRANGER, HELPER],
  )
  await db.exec(LIVE)
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, show_on_discover, extras_photos, extras_packing, extras_expenses, extras_comments)
     VALUES ($1, $2, 'TEST lake weekend', true, true, true, true, true)`,
    [PLAN, OWNER],
  )
  await db.query(`INSERT INTO trip_addresses VALUES ($1, $2, 'share')`, [SHARE, PLAN])
  await db.exec("DROP FUNCTION trip_is_going(uuid, uuid)")
  for (const name of ["trip_is_going", "trip_extra_remove", "trip_expense_save", "trip_expense_hide", "trip_expense_pay", "trip_expense_unpay"])
    await db.exec(fn("100_trip_extras_remove_and_payments", name))
  for (const name of ["trip_packing_add", "trip_packing_tick", "trip_comment_add", "trip_expense_settle"]) await db.exec(fn("099_trip_extras", name))
  for (const file of LIVE_FILES) await db.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"))
  for (const name of ["trip_photo_day_count", "trip_photo_clean_day", "trip_photo_clean_caption", "trip_photo_add"])
    await db.exec(fn("126_photo_captions_days", name))
  const path = "supabase/migrations/147_extras_for_the_group.sql"
  if (existsSync(path)) await db.exec(readFileSync(path, "utf8"))

  for (const who of [MAYA, JO]) await as(who, `SELECT rsvp_to_event($1, 'accepted', NULL, 1, $2)`, [PLAN, SHARE])
  await as(MAYBE, `SELECT rsvp_to_event($1, 'tentative', NULL, 1, $2)`, [PLAN, SHARE])
  await as(null, `SELECT * FROM guest_rsvp_respond($1, $2, 'priya', 'going', $3)`, [PLAN, DEVICE, SHARE])
  priya = (await db.query<{ id: string }>("SELECT id FROM guest_rsvps")).rows[0].id
  await value(OWNER, "cohost_add($1, $2)", [PLAN, MAYA])
  start = db
})
beforeEach(async () => {
  db = (await start.clone()) as PGlite
})

describe("expenses", () => {
  it("a signed-in guest adds one, and the owner sees who added it", async () => {
    await save(OWNER, OWNER, [[OWNER, 10], [JO, 10]])
    const theirs = await save(JO, JO, [[OWNER, 10], [JO, 10]])
    const seen = (await extras(OWNER)).expenses
    expect(seen.find((e) => e.id === theirs)).toMatchObject({ added_by: "Jo", can_edit: true })
    expect(seen.find((e) => e.id !== theirs)).toMatchObject({ added_by: null })
  })

  it("someone who said maybe can add what they paid for, without being charged", async () => {
    expect((await extras(MAYBE)).can_add_expense).toBe(true)
    await save(MAYBE, MAYBE, [[OWNER, 10], [JO, 10]])
    await expect(save(MAYBE, MAYBE, [[OWNER, 10], [MAYBE, 10]])).rejects.toThrow(/only people who are in/)
  })

  it("a guest changes and removes their own, not the owner's", async () => {
    const owners = await save(OWNER, OWNER, [[OWNER, 10], [JO, 10]])
    const theirs = await save(JO, JO, [[OWNER, 10], [JO, 10]])
    expect((await extras(JO)).expenses.map((e) => [e.id, e.can_edit]).sort()).toEqual([[owners, false], [theirs, true]].sort())
    await save(JO, JO, [[OWNER, 12], [JO, 12]], theirs)
    await expect(save(JO, JO, [[OWNER, 1]], owners)).rejects.toThrow(/not yours/)
    await expect(hide(JO, owners)).rejects.toThrow(/not yours/)
    await hide(JO, theirs)
    expect((await extras(OWNER)).expenses.map((e) => e.id)).toEqual([owners])
  })

  it("the owner and a co-host change and remove any", async () => {
    for (const host of [OWNER, MAYA]) {
      const theirs = await save(JO, JO, [[OWNER, 10], [JO, 10]])
      expect((await extras(host)).expenses.find((e) => e.id === theirs)?.can_edit).toBe(true)
      await save(host, JO, [[OWNER, 12], [JO, 12]], theirs)
      expect((await extras(host)).expenses.find((e) => e.id === theirs)?.added_by).toBe("Jo")
      await hide(host, theirs)
    }
  })

  it("not a first-name guest, a stranger, or someone who only has the link", async () => {
    expect((await extras(null, DEVICE, SHARE)).can_add_expense).toBe(false)
    expect((await extras(STRANGER, null, SHARE)).can_add_expense).toBe(false)
    for (const who of [null, STRANGER]) await expect(save(who, OWNER, [[OWNER, 10]])).rejects.toThrow(/on the plan/)
  })

  it("nobody off the plan gets named as paying or owing", async () => {
    await expect(save(JO, STRANGER, [[JO, 10]])).rejects.toThrow(/on the plan/)
    await expect(save(JO, JO, [[STRANGER, 10]])).rejects.toThrow(/who are in/)
  })

  it("someone who left stays on what they were already in", async () => {
    const e = await save(OWNER, OWNER, [[OWNER, 10], [JO, 10]])
    await as(JO, `SELECT rsvp_to_event($1, 'declined', NULL, 1, $2)`, [PLAN, SHARE])
    await save(OWNER, OWNER, [[OWNER, 12], [JO, 12]], e)
    await expect(save(OWNER, OWNER, [[OWNER, 12], [JO, 12]])).rejects.toThrow(/who are in/)
  })

  it("someone who only helps run it isn't counted as going", async () => {
    await db.query(`INSERT INTO itinerary_attendees (itinerary_id, user_id, role, only_cohost) VALUES ($1, $2, 'admin', true)`, [PLAN, HELPER])
    const seen = await extras(HELPER)
    expect(seen.people.some((p) => p.id === HELPER)).toBe(false)
    expect(seen.payers?.some((p) => p.id === HELPER)).toBe(true)
    await save(HELPER, HELPER, [[OWNER, 10], [JO, 10]])
  })
})

describe("a guest with only a first name who paid", () => {
  it("someone with an account names them, with their own share, and people pay them back", async () => {
    const names = (await extras(JO)).payers
    expect(names).toContainEqual({ id: priya, name: "priya", guest: true })
    await save(JO, priya, [[OWNER, 10], [JO, 10], [priya, 10]])
    const seen = await extras(OWNER)
    expect(seen.expenses[0]).toMatchObject({ paid_by: priya, added_by: "Jo" })
    expect(seen.expenses[0].splits).toHaveLength(3)
    expect(seen.expenses[0].splits).toContainEqual({ user_id: priya, amount: 10, paid: true })
    expect(seen.people).toContainEqual({ id: priya, name: "priya", going: false, guest: true })

    const p = await pay(JO, JO, priya)
    expect((await extras(JO)).payments[0]).toMatchObject({ from: JO, to: priya, can_undo: true })
    expect((await extras(MAYA)).payments[0].can_undo).toBe(false)
    await expect(value(MAYA, "trip_expense_unpay($1)", [p])).rejects.toThrow(/not yours/)
    await value(JO, "trip_expense_unpay($1)", [p])
    expect((await extras(JO)).payments).toEqual([])
  })

  it("keeps their name if they're taken off the plan, and the expense can still be edited", async () => {
    const e = await save(JO, priya, [[JO, 10], [priya, 10]])
    await value(OWNER, "trip_answer_remove('guest', $1)", [priya])
    expect((await extras(JO)).people).toContainEqual({ id: priya, name: "priya", going: false, guest: true })
    expect((await extras(JO)).payers?.some((p) => p.id === priya)).toBe(false)
    await save(JO, priya, [[JO, 12], [priya, 12]], e)
    await save(JO, JO, [[JO, 24]], e)
    expect((await extras(JO)).expenses[0]).toMatchObject({ paid_by: JO, splits: [{ user_id: JO, amount: 24, paid: true }] })
  })

  it("can't be put in the split of something someone else paid", async () => {
    await expect(save(JO, JO, [[JO, 10], [priya, 10]])).rejects.toThrow(/who are in/)
  })
})

describe("settling up", () => {
  it("only the person who owes marks it paid", async () => {
    await save(OWNER, OWNER, [[OWNER, 10], [JO, 10]])
    await expect(pay(OWNER, JO, OWNER)).rejects.toThrow(/only the person who owes/)
    await expect(pay(MAYA, JO, OWNER)).rejects.toThrow(/only the person who owes/)
    await pay(JO, JO, OWNER)
    await expect(as(OWNER, "SELECT trip_expense_settle($1, $2, $3)", [PLAN, JO, OWNER])).rejects.toThrow(/permission denied/)
  })

  it("nobody rewrites how big their share is", async () => {
    await save(OWNER, OWNER, [[OWNER, 10], [JO, 10]])
    await expect(as(JO, "UPDATE expense_splits SET amount = 0")).rejects.toThrow(/permission denied/)
    await as(JO, "UPDATE expense_splits SET is_paid = true")
  })
})

describe("chat", () => {
  it("everyone on the plan with an account posts, edits their own, and deletes their own", async () => {
    for (const who of [OWNER, MAYA, JO, MAYBE]) {
      const c = await comment(who)
      await edit(who, c)
      expect((await extras(who)).comments.find((x) => x.id === c)).toMatchObject({ text: "TEST changed", edited: true, can_edit: true, can_remove: true })
      await remove(who, "comment", c)
    }
    expect((await extras(OWNER)).comments).toEqual([])
  })

  it("nobody edits anyone else's, and only the owner deletes anyone's", async () => {
    const c = await comment(JO)
    for (const who of [OWNER, MAYA, MAYBE, STRANGER]) await expect(edit(who, c)).rejects.toThrow(/not yours/)
    await expect(edit(JO, c, "  ")).rejects.toThrow(/some words/)
    await expect(remove(MAYA, "comment", c)).rejects.toThrow(/not yours/)
    expect((await extras(MAYA)).comments[0]).toMatchObject({ edited: false, can_edit: false, can_remove: false })
    await remove(OWNER, "comment", c)
    await expect(edit(JO, c)).rejects.toThrow(/not yours/)
  })

  it("a first-name guest reads it and can't post; a stranger can't post", async () => {
    await comment(JO)
    const guest = await extras(null, DEVICE, SHARE)
    expect(guest.comments).toHaveLength(1)
    expect(guest.can_post).toBe(false)
    for (const who of [null, STRANGER]) await expect(comment(who)).rejects.toThrow(/only the group/)
    await expect(edit(null, guest.comments[0].id)).rejects.toThrow(/permission denied/)
  })
})

describe("the packing list", () => {
  it("the owner and a co-host write it", async () => {
    for (const who of [OWNER, MAYA]) {
      expect((await extras(who)).can_write_packing).toBe(true)
      await pack(who)
    }
    const [first, second] = (await extras(MAYA)).packing
    expect([first.can_remove, second.can_remove]).toEqual([true, true])
    await remove(MAYA, "packing", first.id)
    await remove(OWNER, "packing", second.id)
    expect((await extras(OWNER)).packing).toEqual([])
  })

  it("a signed-in guest can't, but ticks items for themselves", async () => {
    const item = await pack(OWNER)
    const before = await extras(JO)
    expect(before.can_write_packing).toBe(false)
    expect(before.packing[0].can_remove).toBe(false)
    await expect(pack(JO)).rejects.toThrow(/owner and co-hosts/)
    await expect(remove(JO, "packing", item)).rejects.toThrow(/not yours/)
    await value(JO, "trip_packing_tick($1, true)", [item])
    expect((await extras(JO)).packing[0].ticked).toBe(true)
    expect((await extras(OWNER)).packing[0].ticked).toBe(false)
  })
})

describe("photos", () => {
  it("a guest adds one, removes their own and not the owner's; the owner removes both", async () => {
    const owners = await photo(OWNER)
    const theirs = await photo(JO)
    const second = await photo(JO)
    expect((await extras(OWNER)).photos.find((p) => p.id === theirs)).toMatchObject({ by: "Jo", can_remove: true })
    await expect(remove(JO, "photo", owners)).rejects.toThrow(/not yours/)
    await remove(JO, "photo", second)
    await expect(remove(MAYA, "photo", theirs)).rejects.toThrow(/not yours/)
    await remove(OWNER, "photo", theirs)
    await remove(OWNER, "photo", owners)
    expect((await extras(OWNER)).photos).toEqual([])
  })

  it("a first-name guest and a stranger can't add one", async () => {
    for (const who of [null, STRANGER]) await expect(photo(who)).rejects.toThrow(/only the group/)
  })
})
