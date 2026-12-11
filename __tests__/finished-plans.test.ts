/**
 * Story 85: discover, explore, popular places and "steal something next"
 * leave out plans that are over. A plan is shown when its end date is today
 * or later, or it has no date. "Today" is a calendar day where the viewer is.
 * Nothing is deleted: past plans stay on their owner's profile, under "past".
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const db: { rpcRows: any[]; tableRows: Record<string, any[]>; rpcArgs: any[] } = { rpcRows: [], tableRows: {}, rpcArgs: [] }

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
      const ids: string[] | null = args.p_ids
      const data = ids ? db.rpcRows.filter((r) => ids.includes(r.id)) : db.rpcRows.slice(0, args.p_limit)
      return { data, error: null }
    },
    from: (table: string) => query(table),
  }),
}))

import { isOver } from "@/lib/trip-dates"
import { splitPast, stillOn, cardDates, type DiscoverCardData } from "@/lib/discover"
import { stillOnRows } from "@/lib/explore"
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

describe("explore rows", () => {
  it("drops rows that are over before anything is counted", () => {
    const rows = [row("old", "2026-02-04", "2026-02-06"), row("next", "2027-01-02", "2027-01-03"), row("none", null, null)]
    expect(stillOnRows(rows, TODAY).map((r) => r.id)).toEqual(["next", "none"])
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

  it("discover: past plans are not shown, and they do not use up the feed's places", async () => {
    // 60 old plans newer than the one upcoming plan: the upcoming one still shows.
    db.rpcRows = [
      ...Array.from({ length: 60 }, (_, i) => row(`old${i}`, "2026-02-04", "2026-02-06")),
      row("next", "2027-01-02", "2027-01-03"),
      row("undated", null, null),
    ]
    const cards = await fetchDiscoverCards()
    expect(cards.map((c) => c.id)).toEqual(["next", "undated"])
    vi.useRealTimers()
  })

  it("following on home: past plans are not shown", async () => {
    db.tableRows = {
      user_follows: [{ following_id: "f1" }],
      itineraries: [{ id: "old" }, { id: "next" }],
    }
    db.rpcRows = [row("old", "2026-02-04", "2026-02-06"), row("next", "2027-01-02", "2027-01-03")]
    const result = await fetchFollowingCards("me")
    expect(result.cards.map((c) => c.id)).toEqual(["next"])
    vi.useRealTimers()
  })

  it("explore: search, interests and popular places only see plans that are not over", async () => {
    db.tableRows = {
      itineraries: [row("old", "2026-02-04", "2026-02-06", { location: "New Orleans, LA" }), row("next", "2027-01-02", "2027-01-03")],
      activities: [
        { itinerary_id: "old", title: "beignets" },
        { itinerary_id: "next", title: "tacos" },
      ],
      itinerary_categories: [],
    }
    const trips = await fetchExploreTrips()
    expect(trips.map((t) => t.id)).toEqual(["next"])
    vi.useRealTimers()
  })
})

describe("nothing is deleted: the owner's profile keeps past plans, under past", () => {
  it("the profile splits each tab into current and past", () => {
    const src = read("components/public-profile.tsx")
    expect(src).toContain("splitPast")
    expect(src).toMatch(/>\s*past\s*</)
  })
  it("no delete is added to discover or explore data", () => {
    for (const f of ["lib/discover-data.ts", "lib/explore-data.ts"]) expect(read(f)).not.toMatch(/\.delete\(/)
  })
})
