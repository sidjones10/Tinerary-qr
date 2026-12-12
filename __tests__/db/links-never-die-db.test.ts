import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/**
 * Story 89, run against real Postgres: a link that was sent never dies.
 *
 * The database is first brought to where production is today (094, then 105
 * and 111, with plans switched between private and public the way testers
 * did), then 131 runs on top.
 */

const OWNER = "11111111-1111-4111-8111-111111111111"
const FRIEND = "22222222-2222-4222-8222-222222222222"
const STRANGER = "33333333-3333-4333-8333-333333333333"
const SHARE = /^[0-9a-f]{32}$/

let db: PGlite

async function migrate131() {
  await db.exec(readFileSync("supabase/migrations/131_links_never_die.sql", "utf8"))
}

async function plan(title: string, opts: { owner?: string; listed?: boolean } = {}) {
  const listed = opts.listed ?? false
  return one<{ id: string; slug: string }>(
    db,
    "INSERT INTO itineraries (user_id, title, is_public, show_on_discover) VALUES ($1, $2, true, $3) RETURNING id, slug",
    [opts.owner ?? OWNER, title, listed],
  )
}

type Resolved = { found: boolean; id?: string; kind?: string; deleted?: boolean; public?: boolean; slug?: string }

async function open(address: string): Promise<Resolved> {
  return (await one<{ r: Resolved }>(db, "SELECT resolve_trip_address($1) AS r", [address])).r
}

async function shareToken(id: string, uid: string | null): Promise<string | null> {
  await as(db, uid)
  const { t } = await one<{ t: string | null }>(db, "SELECT trip_share_token($1) AS t", [id])
  await as(db, null)
  return t
}

async function setListed(id: string, listed: boolean) {
  await db.query("UPDATE itineraries SET show_on_discover = $2 WHERE id = $1", [id, listed])
}

async function rename(id: string, title: string) {
  await db.query("UPDATE itineraries SET title = $2 WHERE id = $1", [id, title])
}

async function slugOf(id: string) {
  return (await one<{ slug: string }>(db, "SELECT slug FROM itineraries WHERE id = $1", [id])).slug
}

describe("a plan made from now on", () => {
  beforeEach(async () => {
    db = await liveBefore()
    await migrate(db)
    await migrate131()
  })

  it("gets one unguessable share link at creation", async () => {
    const p = await plan("Big Bend road trip")
    const token = await shareToken(p.id, OWNER)
    expect(token).toMatch(SHARE)
    expect(token!.length).toBeGreaterThanOrEqual(16)
    expect(token).not.toContain("bend")
    expect(await open(token!)).toMatchObject({ found: true, id: p.id, kind: "share", deleted: false })
  })

  it("and a readable address, even when it starts private", async () => {
    const p = await plan("Big Bend road trip")
    expect(p.slug).toBe("big-bend-road-trip")
    expect(await open("big-bend-road-trip")).toMatchObject({ found: true, id: p.id, kind: "readable", public: false })
  })

  it("copied link survives private, public, private and a rename, every time", async () => {
    const p = await plan("Big Bend road trip")
    const copied = await shareToken(p.id, OWNER)
    const readable = await slugOf(p.id)
    for (const step of [
      () => setListed(p.id, true),
      () => setListed(p.id, false),
      () => setListed(p.id, true),
      () => rename(p.id, "west texas, finally"),
      () => setListed(p.id, false),
    ]) {
      await step()
      expect(await open(copied!)).toMatchObject({ found: true, id: p.id, deleted: false })
      expect(await shareToken(p.id, OWNER)).toBe(copied)
      expect(await slugOf(p.id)).toBe(readable)
    }
  })

  it("the share link goes only to the owner and people on the plan", async () => {
    const p = await plan("girls night")
    await db.query("INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'member')", [p.id, FRIEND])
    const token = await shareToken(p.id, OWNER)
    expect(await shareToken(p.id, FRIEND)).toBe(token)
    expect(await shareToken(p.id, STRANGER)).toBeNull()
    expect(await shareToken(p.id, null)).toBeNull()
  })

  it("nobody can list share links through the API", async () => {
    const { n } = await one<{ n: number }>(
      db,
      "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'itineraries' AND column_name = 'link_token'",
    )
    expect(n).toBe(0)
    const grants = await db.query(
      "SELECT grantee FROM information_schema.role_table_grants WHERE table_name = 'trip_addresses' AND grantee IN ('anon', 'authenticated')",
    )
    expect(grants.rows).toHaveLength(0)
  })

  it("a stolen copy gets its own share link and readable address", async () => {
    const source = await plan("weekend away", { owner: STRANGER, listed: true })
    await as(db, OWNER)
    const copy = (await one<{ id: string }>(db, "SELECT steal_itinerary($1) AS id", [source.id])).id
    await as(db, null)
    const mine = await shareToken(copy, OWNER)
    expect(mine).toMatch(SHARE)
    expect(mine).not.toBe(await shareToken(source.id, STRANGER))
    expect(await slugOf(copy)).not.toBe(source.slug)
  })

  it("an address is never given to another plan, and never changed or removed", async () => {
    const a = await plan("party")
    const b = await plan("party")
    expect(b.slug).not.toBe(a.slug)
    await expect(db.query("DELETE FROM trip_addresses WHERE itinerary_id = $1", [a.id])).rejects.toThrow()
    await expect(db.query("UPDATE trip_addresses SET itinerary_id = $2 WHERE itinerary_id = $1", [a.id, b.id])).rejects.toThrow()
  })

  it("says deleted only when the plan really was deleted", async () => {
    const p = await plan("bday")
    const token = await shareToken(p.id, OWNER)
    expect(await open("no-such-plan-anywhere")).toEqual({ found: false })
    await db.query("DELETE FROM itineraries WHERE id = $1", [p.id])
    expect(await open(token!)).toMatchObject({ found: true, deleted: true })
    expect(await open("bday")).toMatchObject({ found: true, deleted: true })
  })

  it("a link-guessing miss is only an address no plan ever had", async () => {
    const p = await plan("party")
    await setListed(p.id, true)
    await db.query("CREATE TABLE IF NOT EXISTS link_rate_limits (key text, window_start timestamptz, misses int, PRIMARY KEY (key, window_start))")
    await db.query("SELECT trip_link_gate('k', 'party')")
    await db.query("SELECT trip_link_gate('k', 'nothing-here')")
    const { m } = await one<{ m: number }>(db, "SELECT coalesce(sum(misses), 0)::int AS m FROM link_rate_limits WHERE key = 'k'")
    expect(m).toBe(1)
  })
})

describe("links that died before story 89", () => {
  let crawl: { id: string; slug: string }
  let reunion: { id: string; slug: string }
  let austin: { id: string; slug: string }
  let crawlRandom: string
  let reunionRandom: string

  beforeEach(async () => {
    db = await liveBefore()
    // Before story 72: readable links for everyone, and these were sent.
    crawl = await plan("The Crawl") // private
    reunion = await plan("Family Reunion") // private
    austin = await plan("Austin weekend", { listed: true }) // public
    expect(crawl.slug).toBe("the-crawl")
    await migrate(db) // 105 + 111: private plans move to random links
    crawlRandom = await slugOf(crawl.id)
    reunionRandom = await slugOf(reunion.id)
    // Testers then made The Crawl public: it got a suffixed readable link.
    await setListed(crawl.id, true)
    await migrate131()
  })

  it("every address on record opens its plan again", async () => {
    for (const [address, id] of [
      ["the-crawl", crawl.id],
      [crawlRandom, crawl.id],
      ["family-reunion", reunion.id],
      [reunionRandom, reunion.id],
      ["austin-weekend", austin.id],
    ] as const) {
      expect(await open(address)).toMatchObject({ found: true, id, deleted: false })
    }
  })

  it("the suffixed link from the update still opens the plan", async () => {
    const suffixed = await one<{ address: string }>(
      db,
      "SELECT address FROM trip_addresses WHERE itinerary_id = $1 AND address LIKE 'the-crawl-%'",
      [crawl.id],
    )
    expect(suffixed?.address).toMatch(/^the-crawl-[a-z2-9]{4}$/)
    expect(await open(suffixed.address)).toMatchObject({ found: true, id: crawl.id })
  })

  it("the random link from story 72 is now the plan's share link", async () => {
    expect(await shareToken(reunion.id, OWNER)).toBe(reunionRandom)
    expect(await shareToken(crawl.id, OWNER)).toBe(crawlRandom)
  })

  it("old addresses are legacy; they open the plan for anyone (Sid, 12 Dec)", async () => {
    expect(await open("family-reunion")).toMatchObject({ kind: "legacy", public: false })
    expect(await open("the-crawl")).toMatchObject({ kind: "legacy" })
  })

  it("a private plan's slug is a readable address again, the one it had before", async () => {
    expect(await slugOf(reunion.id)).toBe("family-reunion")
    expect(await slugOf(crawl.id)).toMatch(/^the-crawl-/)
  })

  it("a public plan from the start gets a share link too", async () => {
    expect(await shareToken(austin.id, OWNER)).toMatch(SHARE)
  })

  it("nothing is deleted", async () => {
    const { n } = await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM itineraries")
    expect(n).toBe(3)
    const { c } = await one<{ c: number }>(db, "SELECT count(*)::int AS c FROM trip_link_changes")
    expect(c).toBe(2)
  })
})
