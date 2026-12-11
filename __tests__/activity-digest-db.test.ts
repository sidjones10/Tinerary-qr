/**
 * Story 44: answers and comments go out as one digest per plan per day, and a
 * direct reply is emailed at most once an hour per thread. Runs migration 121
 * in a real Postgres (PGlite).
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE itineraries (id uuid PRIMARY KEY, user_id uuid, title text, slug text, timezone text);
CREATE TABLE guest_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, guest_token uuid, first_name text,
  response text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE itinerary_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, inviter_id uuid, invitee_id uuid,
  status text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, parent_comment_id uuid,
  content text, created_at timestamptz DEFAULT now(), hidden_at timestamptz
);
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = id(1)
const FRIEND = id(2)
const OTHER = id(3)
const PLAN = id(10)
const QUIET = id(11)

// 11 Dec 2026, 7pm in San Antonio.
const NOW = "2026-12-12T01:00:00Z"
const THIS_MORNING = "2026-12-11T15:00:00Z"
const LAST_WEEK = "2026-12-04T15:00:00Z"

let db: PGlite

type Item = { itinerary_id: string; going: number; maybe: number; cant: number; comments: number; window_start: string }

async function items(until = NOW) {
  return (await db.query<Item>(`SELECT * FROM activity_digest_items($1::timestamptz)`, [until])).rows
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(readFileSync("supabase/migrations/121_activity_digest.sql", "utf8"))
  await db.query(
    `INSERT INTO itineraries (id, user_id, title, slug) VALUES ($1, $2, 'austin weekend', 'austin-weekend'), ($3, $2, 'quiet one', null)`,
    [PLAN, OWNER, QUIET],
  )
  await db.query(
    `INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response, updated_at) VALUES
      ($1, gen_random_uuid(), 'maya', 'going', $2),
      ($1, gen_random_uuid(), 'dani', 'going', $2),
      ($1, gen_random_uuid(), 'lee', 'no', $2),
      ($1, gen_random_uuid(), 'old', 'going', $3),
      ($4, gen_random_uuid(), 'old', 'maybe', $3)`,
    [PLAN, THIS_MORNING, LAST_WEEK, QUIET],
  )
  await db.query(
    `INSERT INTO itinerary_invitations (itinerary_id, inviter_id, invitee_id, status, updated_at) VALUES
      ($1, $2, $3, 'accepted', $4),
      ($1, $2, $2, 'accepted', $4),
      ($1, $2, $5, 'pending', $4)`,
    [PLAN, OWNER, FRIEND, THIS_MORNING, OTHER],
  )
  await db.query(
    `INSERT INTO comments (itinerary_id, user_id, content, created_at, hidden_at) VALUES
      ($1, $2, 'so in', $3, null),
      ($1, $4, 'me too', $3, null),
      ($1, $5, 'my own note', $3, null),
      ($1, $2, 'spam', $3, $3)`,
    [PLAN, FRIEND, THIS_MORNING, OTHER, OWNER],
  )
})

describe("activity_digest_items", () => {
  it("counts today's answers and comments by others, as they stand", async () => {
    const rows = await items()
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.itinerary_id).toBe(PLAN)
    // maya, dani and the signed-in friend; not the owner's own answer, not last week's.
    expect(row.going).toBe(3)
    expect(row.maybe).toBe(0)
    expect(row.cant).toBe(1)
    // the owner's own comment and the hidden one are left out.
    expect(row.comments).toBe(2)
  })

  it("leaves out a plan with nothing new today", async () => {
    const rows = await items()
    expect(rows.find((r) => r.itinerary_id === QUIET)).toBeUndefined()
  })
})

describe("claim_activity_digest", () => {
  it("sends at most one digest per plan per day, and the next one starts where it stopped", async () => {
    const first = await db.query<{ ok: boolean }>(
      `SELECT claim_activity_digest($1, $2, '2026-12-11', $3::timestamptz - interval '1 day', $3::timestamptz, '{}') AS ok`,
      [PLAN, OWNER, NOW],
    )
    expect(first.rows[0].ok).toBe(true)
    const again = await db.query<{ ok: boolean }>(
      `SELECT claim_activity_digest($1, $2, '2026-12-11', $3::timestamptz - interval '1 day', $3::timestamptz, '{}') AS ok`,
      [PLAN, OWNER, NOW],
    )
    expect(again.rows[0].ok).toBe(false)

    // Right after the send, nothing is left to report.
    expect(await items("2026-12-12T01:30:00Z")).toHaveLength(0)

    // One new comment tomorrow morning is all tomorrow's digest holds.
    await db.query(`INSERT INTO comments (itinerary_id, user_id, content, created_at) VALUES ($1, $2, 'what time?', '2026-12-12T15:00:00Z')`, [PLAN, FRIEND])
    const tomorrow = await items("2026-12-13T01:00:00Z")
    expect(tomorrow).toHaveLength(1)
    expect(tomorrow[0]).toMatchObject({ going: 0, maybe: 0, cant: 0, comments: 1 })
  })

  it("gives the day back when the email could not be sent", async () => {
    await db.query(`SELECT release_activity_digest($1, '2026-12-11')`, [PLAN])
    const retry = await db.query<{ ok: boolean }>(
      `SELECT claim_activity_digest($1, $2, '2026-12-11', $3::timestamptz - interval '1 day', $3::timestamptz, '{}') AS ok`,
      [PLAN, OWNER, NOW],
    )
    expect(retry.rows[0].ok).toBe(true)
  })
})

describe("a changed answer counts on the day it changed", () => {
  it("moves updated_at when the status changes", async () => {
    await db.query(`UPDATE itinerary_invitations SET status = 'declined' WHERE invitee_id = $1`, [OTHER])
    const row = await db.query<{ recent: boolean }>(
      `SELECT updated_at > now() - interval '1 minute' AS recent FROM itinerary_invitations WHERE invitee_id = $1`,
      [OTHER],
    )
    expect(row.rows[0].recent).toBe(true)
  })
})

describe("claim_comment_reply_email", () => {
  it("allows one reply email per thread and person per hour", async () => {
    const thread = id(50)
    const claim = async (comment: number, recipient = FRIEND) =>
      (await db.query<{ ok: boolean }>(`SELECT claim_comment_reply_email($1, $2, $3) AS ok`, [thread, recipient, id(comment)])).rows[0].ok

    expect(await claim(51)).toBe(true)
    expect(await claim(52)).toBe(false)
    // someone else in the same thread still gets theirs
    expect(await claim(53, OTHER)).toBe(true)

    // an hour later the next reply is emailed again
    await db.query(`UPDATE comment_reply_emails SET sent_at = now() - interval '61 minutes'`)
    expect(await claim(54)).toBe(true)
  })
})

describe("who can call it", () => {
  it("is not open to the browser", () => {
    const sql = readFileSync("supabase/migrations/121_activity_digest.sql", "utf8")
    for (const fn of ["activity_digest_items", "claim_activity_digest", "release_activity_digest", "claim_comment_reply_email"]) {
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`))
    }
  })
})
