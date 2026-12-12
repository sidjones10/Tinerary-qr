/**
 * Story 87: cover photos, up to three, and all of them show.
 *
 * Discover's own feed read a plan's cover photos, but every other place that
 * draws the same card (the home page's "following" tab, saved and liked
 * plans, profiles, explore, the owner's cover preview) asked for the cards
 * by id and never read the photos, so a plan with three cover photos showed
 * none of them there. These tests pin that every card loader reads them, and
 * the small rules the card uses to move between panels.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const db = {
  rpcRows: [] as any[],
  media: [] as any[],
  follows: [] as any[],
  itineraries: [] as any[],
  saved: [] as any[],
}

function query(table: string) {
  const rows = () =>
    table === "itinerary_cover_media" ? db.media : table === "user_follows" ? db.follows : table === "saved_itineraries" ? db.saved : db.itineraries
  const filters: ((r: any) => boolean)[] = []
  const q: any = {
    select: () => q,
    eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), q),
    in: (col: string, vals: unknown[]) => (filters.push((r) => vals.includes(r[col])), q),
    order: () => q,
    limit: () => q,
    then: (resolve: (v: any) => void) => resolve({ data: rows().filter((r) => filters.every((f) => f(r))), error: null }),
  }
  return q
}

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (_name: string, args: any) => {
      const ids: string[] | null = args.p_ids
      return { data: ids ? db.rpcRows.filter((r) => ids.includes(r.id)) : db.rpcRows, error: null }
    },
    from: (table: string) => query(table),
  }),
}))

import { fetchCardsByIds, fetchDiscoverCards, fetchFollowingCards, fetchKeptCards } from "@/lib/discover-data"
import { coverPanels, dragTarget, panelCount } from "@/lib/cover-media"

const row = (id: string) => ({ id, slug: id, title: `plan ${id}`, kind: "trip", start_date: null, end_date: null, date_tbd: true, location: "Austin, TX", author_id: "owner", author_name: "maya", stop_count: 3, first_stops: [] })
const photo = (id: string, position: number) => ({ itinerary_id: id, kind: "photo", url: `https://x.supabase.co/storage/v1/object/public/cover-media/${id}/${position}.jpg`, poster_url: null, position, under_review: false })

beforeEach(() => {
  db.rpcRows = [row("crawl"), row("bday"), row("plain")]
  // The Crawl has three cover photos, saved out of order; Bday has two.
  db.media = [photo("crawl", 2), photo("crawl", 0), photo("crawl", 1), photo("bday", 0), photo("bday", 1)]
  db.follows = [{ follower_id: "me", following_id: "owner" }]
  db.itineraries = db.rpcRows.map((r) => ({ id: r.id, user_id: "owner", is_public: true, show_on_discover: true, hidden_from_discover: false }))
  db.saved = [{ user_id: "me", type: "save", itinerary_id: "crawl" }]
})

const urls = (card: any) => (card.coverMedia ?? []).map((m: any) => m.url.split("/").slice(-2).join("/"))

describe("every card loader reads the cover photos, in the owner's order", () => {
  it("discover's feed", async () => {
    const cards = await fetchDiscoverCards()
    expect(urls(cards.find((c) => c.id === "crawl"))).toEqual(["crawl/0.jpg", "crawl/1.jpg", "crawl/2.jpg"])
  })

  it("cards asked for by id (explore, profiles, the cover preview)", async () => {
    const cards = await fetchCardsByIds(["crawl", "bday", "plain"])
    expect(urls(cards[0])).toEqual(["crawl/0.jpg", "crawl/1.jpg", "crawl/2.jpg"])
    expect(urls(cards[1])).toEqual(["bday/0.jpg", "bday/1.jpg"])
    expect(cards[2].coverMedia ?? []).toEqual([])
  })

  it("the home page's following tab", async () => {
    const { cards } = await fetchFollowingCards("me")
    expect(urls(cards.find((c) => c.id === "crawl"))).toHaveLength(3)
    expect(urls(cards.find((c) => c.id === "bday"))).toHaveLength(2)
  })

  it("saved plans", async () => {
    const cards = await fetchKeptCards("me", "save")
    expect(urls(cards[0])).toHaveLength(3)
  })
})

describe("panels", () => {
  it("three cover photos make four panels: the photos in order, then the plan", () => {
    const panels = coverPanels([{ url: "a", kind: "photo" }, { url: "b", kind: "photo" }, { url: "c", kind: "photo" }], "trip")
    expect(panels.map((p) => p.type)).toEqual(["media", "media", "media", "plan"])
    expect(panels.map((p) => p.label)).toEqual(["photo 1 of 3", "photo 2 of 3", "photo 3 of 3", "the trip"])
  })

  it('says where you are as "2 of 4"', () => {
    expect(panelCount(1, 4)).toBe("2 of 4")
    expect(panelCount(3, 4)).toBe("4 of 4")
  })

  it("a mouse drag moves one panel when it goes far enough, never past the ends", () => {
    const width = 400
    expect(dragTarget(0, -100, width, 4)).toBe(1) // dragged left a quarter: next
    expect(dragTarget(1, 100, width, 4)).toBe(0) // dragged right: previous
    expect(dragTarget(1, -20, width, 4)).toBe(1) // a nudge: stays
    expect(dragTarget(3, -300, width, 4)).toBe(3) // the plan is the last panel
    expect(dragTarget(0, 300, width, 4)).toBe(0)
    expect(dragTarget(0, -900, width, 4)).toBe(2) // a long drag can skip one
  })
})
