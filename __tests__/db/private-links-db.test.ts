import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/**
 * Story 72 (finishing story 53), run against real Postgres.
 *
 * Private plans get a random link of at least 16 characters with nothing of
 * the title in it; a stolen copy gets its own; renaming never moves a plan
 * onto another plan's link; old readable links of private plans only lead on
 * for people already on the plan; stealing twice offers the copy you have.
 */

const OWNER = "11111111-1111-4111-8111-111111111111"
const FRIEND = "22222222-2222-4222-8222-222222222222"
const STRANGER = "33333333-3333-4333-8333-333333333333"
const RANDOM = /^[0-9a-f]{32}$/

let db: PGlite

async function plan(title: string, opts: { owner?: string; listed?: boolean } = {}) {
  const listed = opts.listed ?? false
  return one<{ id: string; slug: string }>(
    db,
    "INSERT INTO itineraries (user_id, title, is_public, show_on_discover) VALUES ($1, $2, $3, $3) RETURNING id, slug",
    [opts.owner ?? OWNER, title, listed],
  )
}

async function slugOf(id: string) {
  return (await one<{ slug: string }>(db, "SELECT slug FROM itineraries WHERE id = $1", [id])).slug
}

async function resolve(slug: string) {
  return (await one<{ id: string | null }>(db, "SELECT resolve_trip_slug($1) AS id", [slug])).id
}

async function oldLink(slug: string) {
  return (await one<{ slug: string | null }>(db, "SELECT resolve_old_trip_link($1) AS slug", [slug])).slug
}

describe("links made from now on", () => {
  beforeEach(async () => {
    db = await liveBefore()
    await migrate(db)
  })

  it("a private plan gets a random link of 16+ characters with no title in it", async () => {
    const p = await plan("New Orleans three days")
    expect(p.slug).toMatch(RANDOM)
    expect(p.slug.length).toBeGreaterThanOrEqual(16)
    expect(p.slug).not.toContain("orleans")
    expect(await resolve(p.slug)).toBe(p.id)
    expect(await resolve("new-orleans-three-days")).toBeNull()
  })

  it("a public, listed plan keeps a readable link", async () => {
    const p = await plan("Austin weekend", { listed: true })
    expect(p.slug).toBe("austin-weekend")
  })

  it("a stolen copy always gets its own new link", async () => {
    const source = await plan("New Orleans three days", { owner: STRANGER, listed: true })
    await as(db, OWNER)
    const copy = (await one<{ id: string }>(db, "SELECT steal_itinerary($1) AS id", [source.id])).id
    expect(copy).not.toBe(source.id)
    const link = await slugOf(copy)
    expect(link).toMatch(RANDOM)
    expect(link).not.toBe(source.slug)
    expect(await resolve(link)).toBe(copy)
    expect(await resolve(source.slug)).toBe(source.id)
  })

  it("renaming never moves a plan onto another plan's link", async () => {
    const a = await plan("girls night")
    const b = await plan("birthday dinner")
    await db.query("UPDATE itineraries SET title = 'girls night' WHERE id = $1", [b.id])
    expect(await slugOf(b.id)).toBe(b.slug)
    expect(await slugOf(a.id)).toBe(a.slug)
    expect(a.slug).not.toBe(b.slug)

    const pub = await plan("austin weekend", { listed: true })
    await db.query("UPDATE itineraries SET title = 'something else' WHERE id = $1", [pub.id])
    expect(await slugOf(pub.id)).toBe("austin-weekend")
  })

  it("stealing again returns the copy you have, unless you ask for another", async () => {
    const source = await plan("weekend away", { owner: STRANGER, listed: true })
    await as(db, OWNER)
    const first = (await one<{ id: string }>(db, "SELECT steal_itinerary($1) AS id", [source.id])).id
    const again = (await one<{ id: string }>(db, "SELECT steal_itinerary($1) AS id", [source.id])).id
    expect(again).toBe(first)
    const another = (await one<{ id: string }>(db, "SELECT steal_itinerary($1, true) AS id", [source.id])).id
    expect(another).not.toBe(first)
    expect(await slugOf(another)).not.toBe(await slugOf(first))
  })
})

describe("plans that already had a readable private link", () => {
  let priv: { id: string; slug: string }

  beforeEach(async () => {
    db = await liveBefore()
    priv = await plan("New Orleans three days") // live today: readable
    expect(priv.slug).toBe("new-orleans-three-days")
    await db.query("INSERT INTO itinerary_attendees (itinerary_id, user_id, role) VALUES ($1, $2, 'member')", [priv.id, FRIEND])
    await migrate(db)
  })

  it("get a random link, and the old one no longer opens the plan by itself", async () => {
    const link = await slugOf(priv.id)
    expect(link).toMatch(RANDOM)
    expect(await resolve(link)).toBe(priv.id)
    expect(await resolve("new-orleans-three-days")).toBeNull()
  })

  it("the old link leads on to the new one for the owner and people on the plan", async () => {
    const link = await slugOf(priv.id)
    await as(db, OWNER)
    expect(await oldLink("new-orleans-three-days")).toBe(link)
    await as(db, FRIEND)
    expect(await oldLink("New-Orleans-Three-Days")).toBe(link)
  })

  it("the old link tells a stranger or a signed-out visitor nothing", async () => {
    await as(db, STRANGER)
    expect(await oldLink("new-orleans-three-days")).toBeNull()
    await as(db, null)
    expect(await oldLink("new-orleans-three-days")).toBeNull()
  })

  it("an old link is never handed to a different plan", async () => {
    const other = await plan("New Orleans three days", { owner: STRANGER, listed: true })
    expect(other.slug).not.toBe("new-orleans-three-days")
  })

  it("nothing is deleted", async () => {
    const { n } = await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM itineraries")
    expect(n).toBe(1)
    const { old_slug } = await one<{ old_slug: string }>(db, "SELECT old_slug FROM trip_link_changes WHERE itinerary_id = $1", [priv.id])
    expect(old_slug).toBe("new-orleans-three-days")
  })
})
