/**
 * Story 85, as Sid revised it on 11 Dec: plans that are over still show on
 * discover, explore, popular places and "steal something next", but after
 * the ones still to come, and their card says "past". A plan is over when its
 * last day is before today, compared as calendar days where the viewer is; a
 * plan with no date is never over. On the owner's profile they sit under "past".
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const db: { rpcRows: any[]; tableRows: Record<string, any[]>; rpcArgs: any[]; rejectToday?: boolean } = { rpcRows: [], tableRows: {}, rpcArgs: [] }

function query(table: string) {
  const rows = () => db.tableRows[table] ?? []
  const q: any = {
    select: () => q,
    eq: () => q,
    in: () => q,
    order: () => q,
    limit: () => q,
    then: (resolve: any) => resolve({ data: rows(), error: null }),
  }
  return q
}

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (_name: string, args: any) => {
      db.rpcArgs.push(args)
      if (db.rejectToday && "p_today" in args) {
        return { data: null, error: { code: "PGRST202", message: "Could not find the function public.discover_cards(p_ids, p_limit, p_offset, p_today)" } }
      }
      const ids: string[] | null = args.p_ids
      const data = ids ? db.rpcRows.filter((r) => ids.includes(r.id)) : db.rpcRows.slice(0, args.p_limit)
      return { data, error: null }
    },
    from: (table: string) => query(table),
  }),
}))

import { isOver } from "@/lib/trip-dates"
import { splitPast, stillOn, upcomingFirst, cardDates, type DiscoverCardData } from "@/lib/discover"
import { searchTrips, upcomingRowsFirst, popularPlaces } from "@/lib/explore"
import { fetchDiscoverCards, fetchFollowingCards } from "@/lib/discover-data"
import { fetchExploreTrips } from "@/lib/explore-data"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

const TODAY = "2026-12-11"

const row = (id: string, start: string | null, end: string | null, extra: Record<string, unknown> = {}) => ({
  id,
  slug: id,
  title: `plan ${id}`,
  kind: "trip",
  start_date: start,
  end_date: end,
  date_tbd: false,
  location: "Austin, TX",
  share_precise_location: true,
  is_template: false,
  stop_count: 3,
  first_stops: ["a", "b", "c"],
  ...extra,
})

const card = (id: string, start: string | null, end: string | null, dateTbd = false): DiscoverCardData => ({
  id,
  slug: id,
  title: id,
  kind: "trip",
  startDate: start,
  endDate: end,
  dateTbd,
  location: "Austin, TX",
  imageUrl: null,
  author: { id: "a", name: "someone", avatarUrl: null },
  steals: 0,
  saves: 0,
  saved: false,
  stopCount: 3,
  firstStops: [],
})

describe("isOver: compared as calendar days", () => {
  it("a plan that ended yesterday is over", () => {
    expect(isOver("2026-12-08", "2026-12-10", false, TODAY)).toBe(true)
  })
  it("a plan that ends today is not over", () => {
    expect(isOver("2026-12-09", "2026-12-11", false, TODAY)).toBe(false)
  })
  it("a one-day plan today, with no end date, is not over", () => {
    expect(isOver("2026-12-11", null, false, TODAY)).toBe(false)
  })
  it("a one-day plan yesterday, with no end date, is over", () => {
    expect(isOver("2026-12-10", null, false, TODAY)).toBe(true)
  })
  it("a plan with no date is never over", () => {
    expect(isOver(null, null, false, TODAY)).toBe(false)
    expect(isOver("2025-02-01", "2025-02-03", true, TODAY)).toBe(false)
  })
  it("last february is over", () => {
    expect(isOver("2026-02-04", "2026-02-06", false, TODAY)).toBe(true)
  })
  it("a timestamp stored with the date does not shift it a day", () => {
    // Only the calendar day in the value counts, never a zone conversion of it.
    expect(isOver("2026-12-11T00:00:00+00:00", "2026-12-11T00:00:00+00:00", false, TODAY)).toBe(false)
  })
})

describe("stillOn and splitPast", () => {
  const cards = [
    card("old", "2026-02-04", "2026-02-06"),
    card("now", "2026-12-10", "2026-12-12"),
    card("later", "2027-03-01", "2027-03-03"),
    card("undated", null, null),
    card("tbd", "2025-01-01", "2025-01-02", true),
  ]
  it("keeps plans ending today or later and plans with no date, in order", () => {
    expect(stillOn(cards, TODAY).map((c) => c.id)).toEqual(["now", "later", "undated", "tbd"])
  })
  it("splits a list into current and past without losing any", () => {
    const { current, past } = splitPast(cards, TODAY)
    expect(current.map((c) => c.id)).toEqual(["now", "later", "undated", "tbd"])
    expect(past.map((c) => c.id)).toEqual(["old"])
  })
})

describe("upcomingFirst", () => {
  it("keeps every plan, with the ones that are over after the rest, each group in its own order", () => {
    const cards = [card("old1", "2026-02-04", "2026-02-06"), card("next", "2027-01-02", null), card("old2", "2025-05-01", null), card("none", null, null)]
    expect(upcomingFirst(cards, TODAY).map((c) => c.id)).toEqual(["next", "none", "old1", "old2"])
  })
})

describe("explore rows", () => {
  it("keeps rows that are over, after the rest", () => {
    const rows = [row("old", "2026-02-04", "2026-02-06"), row("next", "2027-01-02", "2027-01-03")]
    expect(upcomingRowsFirst(rows, TODAY).map((r) => r.id)).toEqual(["next", "old"])
  })
  it("search puts a plan that is over after one still to come, even when it matches better", () => {
    const trips = [
      { id: "old", title: "tacos tacos", kind: "trip" as const, location: null, stops: [], categories: [], over: true },
      { id: "next", title: "brunch", kind: "trip" as const, location: null, stops: ["tacos"], categories: [], over: false },
    ]
    expect(searchTrips(trips, "tacos").map((t) => t.id)).toEqual(["next", "old"])
  })
})

describe("a date not in this year shows its year", () => {
  const now = new Date(2026, 11, 11)
  it("last february says 2026 only when viewed in another year", () => {
    expect(cardDates({ startDate: "2026-02-04", endDate: "2026-02-06", dateTbd: false }, now)).toBe("feb 4–6")
    expect(cardDates({ startDate: "2027-02-04", endDate: "2027-02-06", dateTbd: false }, now)).toBe("feb 4–6, 2027")
    expect(cardDates({ startDate: "2025-02-04", endDate: "2025-02-06", dateTbd: false }, now)).toBe("feb 4–6, 2025")
  })
})

describe("the feeds leave out plans that are over", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0))
    db.rpcRows = []
    db.tableRows = {}
    db.rpcArgs = []
  })

  it("discover: the order comes from the ranking in Supabase, asked with the viewer's own day", async () => {
    db.rpcRows = [row("old", "2026-02-04", "2026-02-06"), row("next", "2027-01-02", "2027-01-03"), row("undated", null, null)]
    const cards = await fetchDiscoverCards()
    expect(cards.map((c) => c.id)).toEqual(["old", "next", "undated"])
    expect(db.rpcArgs[0]).toMatchObject({ p_ids: null, p_limit: 60, p_today: TODAY })
    vi.useRealTimers()
  })

  it("discover: still works against the database before migration 114 (no p_today)", async () => {
    db.rpcRows = [row("next", "2027-01-02", "2027-01-03")]
    db.rejectToday = true
    const cards = await fetchDiscoverCards()
    expect(cards.map((c) => c.id)).toEqual(["next"])
    expect(db.rpcArgs.at(-1)).not.toHaveProperty("p_today")
    db.rejectToday = false
    vi.useRealTimers()
  })

  it("following on home: past plans show after the ones still to come", async () => {
    db.tableRows = {
      user_follows: [{ following_id: "f1" }],
      itineraries: [{ id: "old" }, { id: "next" }],
    }
    db.rpcRows = [row("old", "2026-02-04", "2026-02-06"), row("next", "2027-01-02", "2027-01-03")]
    const result = await fetchFollowingCards("me")
    expect(result.cards.map((c) => c.id)).toEqual(["next", "old"])
    vi.useRealTimers()
  })

  it("explore: plans that are over are still searched and counted, after the rest", async () => {
    db.tableRows = {
      itineraries: [row("old", "2026-02-04", "2026-02-06", { location: "New Orleans, LA" }), row("next", "2027-01-02", "2027-01-03")],
      activities: [
        { itinerary_id: "old", title: "beignets" },
        { itinerary_id: "next", title: "tacos" },
      ],
      itinerary_categories: [],
    }
    const trips = await fetchExploreTrips()
    expect(trips.map((t) => [t.id, t.over])).toEqual([["next", false], ["old", true]])
    expect(popularPlaces(trips).map((p) => p.name)).toContain("New Orleans")
    vi.useRealTimers()
  })
})

describe("nothing is deleted: the owner's profile keeps past plans, under past", () => {
  it("the profile splits each tab into current and past", () => {
    const src = read("components/public-profile.tsx")
    expect(src).toContain("splitPast")
    expect(src).toMatch(/>\s*past\s*</)
  })
  it("a card for a plan that is over says past", () => {
    expect(read("components/discover/discover-card.tsx")).toMatch(/isOver\(/)
  })
  it("no delete is added to discover or explore data", () => {
    for (const f of ["lib/discover-data.ts", "lib/explore-data.ts"]) expect(read(f)).not.toMatch(/\.delete\(/)
  })
})
