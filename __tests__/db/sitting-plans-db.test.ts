import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/** Story 117 (migration 143), in a real Postgres: which plan counts as left sitting, and for how long it is shown. */
const OWNER = "11111111-1111-4111-8111-111111111111"
const FRIEND = "22222222-2222-4222-8222-222222222222"
const STOP = [{ title: "tacos" }]

let db: PGlite

beforeEach(async () => {
  db = await liveBefore()
  await migrate(db)
  await db.exec(`
    CREATE TABLE drafts (id uuid primary key default gen_random_uuid(), user_id uuid, title text, type text default 'trip', start_date date, end_date date,
      activities jsonb, is_published boolean default false, updated_at timestamptz default now());
    CREATE TABLE guest_rsvps (id uuid primary key default gen_random_uuid(), itinerary_id uuid, first_name text);
    CREATE TABLE pending_invitations (id uuid primary key default gen_random_uuid(), itinerary_id uuid);
  `)
  await db.exec(readFileSync("supabase/migrations/143_sitting_plans.sql", "utf8"))
  await as(db, OWNER)
})

async function draft(over: { title?: string; date?: string | null; stops?: unknown[]; hours?: number; published?: boolean } = {}) {
  const { title = "TEST lake", date = null, stops = [], hours = 49, published = false } = over
  return (
    await one<{ id: string }>(
      db,
      "INSERT INTO drafts (user_id, title, start_date, end_date, activities, is_published, updated_at) VALUES ($1,$2,$3::date,$3::date,$4::jsonb,$5, now() - make_interval(hours => $6)) RETURNING id",
      [OWNER, title, date, JSON.stringify(stops), published, hours],
    )
  ).id
}

async function plan(over: { title?: string; date?: string | null; hours?: number; stolen?: string | null } = {}) {
  const { title = "TEST plan", date = "2099-05-01", hours = 49, stolen = null } = over
  return (
    await one<{ id: string }>(
      db,
      "INSERT INTO itineraries (user_id, title, start_date, end_date, date_tbd, stolen_from_id, is_public, updated_at) VALUES ($1,$2,$3::date,$3::date,$3::date IS NULL,$4,true, now() - make_interval(hours => $5)) RETURNING id",
      [OWNER, title, date, stolen, hours],
    )
  ).id
}

type Row = { id: string; source: string; missing: string; title: string }
const sitting = () => one<Row | undefined>(db, "SELECT * FROM my_sitting_plan()")

describe("what counts as sitting", () => {
  it("a draft names what is missing: stops, then a date, then people", async () => {
    const id = await draft()
    expect(await sitting()).toMatchObject({ id, source: "draft", missing: "stops" })
    await db.query("UPDATE drafts SET activities = $1::jsonb", [JSON.stringify([{ title: "  " }])])
    expect((await sitting())!.missing).toBe("stops")
    await db.query("UPDATE drafts SET activities = $1::jsonb", [JSON.stringify(STOP)])
    expect((await sitting())!.missing).toBe("date")
    await db.query("UPDATE drafts SET start_date = '2099-05-01'")
    expect((await sitting())!.missing).toBe("people")
  })

  it("not before 48 hours, not once sent, not without a title, not once its date is past", async () => {
    await draft({ hours: 47 })
    await draft({ published: true })
    await draft({ title: " " })
    await draft({ date: "2020-01-01" })
    expect(await sitting()).toBeUndefined()
  })

  it("a made plan with nobody on it, dated or still picking a date", async () => {
    const id = await plan()
    expect(await sitting()).toMatchObject({ id, source: "plan", missing: "people" })
    await db.query("UPDATE itineraries SET start_date = null, end_date = null, date_tbd = true")
    expect(await sitting()).toMatchObject({ id, missing: "people" })
  })

  it("never a stolen copy, one that is over, or one with anybody on it", async () => {
    await plan({ stolen: FRIEND })
    await plan({ date: "2020-01-01" })
    const invited = await plan()
    const answered = await plan()
    const pending = await plan()
    const joined = await plan()
    await db.query("INSERT INTO itinerary_invitations (itinerary_id, inviter_id, invitee_id) VALUES ($1,$2,$3)", [invited, OWNER, FRIEND])
    await db.query("INSERT INTO guest_rsvps (itinerary_id, first_name) VALUES ($1,'Ana')", [answered])
    await db.query("INSERT INTO pending_invitations (itinerary_id) VALUES ($1)", [pending])
    await db.query("INSERT INTO itinerary_attendees (itinerary_id, user_id) VALUES ($1,$2)", [joined, FRIEND])
    expect(await sitting()).toBeUndefined()
  })

  it("the owner being on their own plan is still nobody", async () => {
    const id = await plan()
    await db.query("INSERT INTO itinerary_attendees (itinerary_id, user_id) VALUES ($1,$2)", [id, OWNER])
    expect(await sitting()).toMatchObject({ id })
  })
})

describe("when it goes away", () => {
  it("'just save it' leaves the plan alone", async () => {
    const id = await plan()
    await db.query("SELECT note_just_saved($1)", [id])
    await db.query("UPDATE plan_sitting SET opened_at = now() - interval '9 days'")
    expect(await sitting()).toBeUndefined()
  })

  it("opening it puts it away for 48 hours, and someone else opening it doesn't", async () => {
    const id = await draft()
    await as(db, FRIEND)
    await db.query("SELECT note_plan_opened($1)", [id])
    await as(db, OWNER)
    expect(await sitting()).toMatchObject({ id })
    await db.query("SELECT note_plan_opened($1)", [id])
    expect(await sitting()).toBeUndefined()
    await db.query("UPDATE plan_sitting SET opened_at = now() - interval '49 hours'")
    expect(await sitting()).toMatchObject({ id })
  })

  it("a week after it was first shown it never shows again, and the next one does", async () => {
    const older = await draft({ hours: 200 })
    const newer = await draft({ hours: 100 })
    expect((await sitting())!.id).toBe(older)
    expect((await sitting())!.id).toBe(older)
    await db.query("UPDATE plan_sitting SET first_shown_at = now() - interval '8 days'")
    expect((await sitting())!.id).toBe(newer)
  })

  it("is each person's own, and nothing signed out", async () => {
    await draft()
    await as(db, FRIEND)
    expect(await sitting()).toBeUndefined()
    await as(db, null)
    expect(await sitting()).toBeUndefined()
  })

  it("deleting the draft takes its note with it", async () => {
    await draft()
    await sitting()
    await db.query("DELETE FROM drafts")
    expect(Number((await one<{ n: string }>(db, "SELECT count(*) n FROM plan_sitting")).n)).toBe(0)
  })
})
