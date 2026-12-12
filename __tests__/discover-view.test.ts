/**
 * Story 101 (replaces 68b's plans / photos): discover's standard and full
 * screen views. How the choice is kept, the card's cover, and the weekly
 * report's per-view figures.
 */
import { describe, expect, it } from "vitest"
import { planCover, readDeviceView, writeDeviceView } from "@/lib/discover-view"
import type { DiscoverCardData } from "@/lib/discover"

const card = (over: Partial<DiscoverCardData> = {}): DiscoverCardData => ({
  id: "a",
  slug: "a",
  title: "4 days in amsterdam",
  kind: "trip",
  startDate: null,
  endDate: null,
  dateTbd: true,
  location: "amsterdam",
  imageUrl: null,
  author: { id: "u", name: "maya", avatarUrl: null },
  steals: 0,
  saves: 0,
  saved: false,
  stopCount: 3,
  firstStops: ["a", "b", "c"],
  ...over,
})

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `/p${i}.jpg`, kind: "photo" as const }))

describe("remembering on the device", () => {
  const store = () => {
    const map = new Map<string, string>()
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    }
  }
  it("round-trips the choice", () => {
    const s = store()
    expect(readDeviceView(s)).toBeNull()
    writeDeviceView(s, "full")
    expect(readDeviceView(s)).toBe("full")
  })
  it("never throws when storage is blocked", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
    }
    expect(readDeviceView(broken)).toBeNull()
    expect(() => writeDeviceView(broken, "full")).not.toThrow()
    expect(readDeviceView(null)).toBeNull()
  })
})

describe("the plans card when there is cover media", () => {
  it("uses the first photo as its cover", () => {
    expect(planCover(card({ imageUrl: "/old.jpg", coverMedia: photos(3) }))).toBe("/p0.jpg")
  })
  it("uses a video's poster frame", () => {
    expect(planCover(card({ imageUrl: "/old.jpg", coverMedia: [{ url: "/v.mp4", kind: "video", poster: "/v.jpg" }] }))).toBe("/v.jpg")
  })
  it("keeps the old cover without cover media", () => {
    expect(planCover(card({ imageUrl: "/old.jpg" }))).toBe("/old.jpg")
    expect(planCover(card())).toBeNull()
  })
})

describe("the admin weekly report counts each view", async () => {
  const { DISCOVER_VIEW_ROWS, DISCOVER_FULL_METRICS, metricMap } = await import("@/lib/admin-metrics")
  it("has visits, plans seen, opens, saves and steals for standard and for full screen", () => {
    expect(DISCOVER_VIEW_ROWS.map((r) => r.label)).toEqual(["visits", "plans seen", "opens", "saves", "steals"])
    for (const row of DISCOVER_VIEW_ROWS) {
      expect(row.standard).toMatch(/_standard$/)
      expect(row.full).toMatch(/_full$/)
      expect(row.help.length).toBeGreaterThan(10)
    }
    // Plans seen, saves and steals are also shown per visit.
    expect(DISCOVER_VIEW_ROWS.filter((r) => r.perVisit).map((r) => r.label)).toEqual(["plans seen", "saves", "steals"])
  })
  it("counts discover visits and how many of them enter full screen", () => {
    expect(DISCOVER_FULL_METRICS.map((m) => m.key)).toEqual(["discover_visits", "discover_visits_entered_full"])
  })
  it("reads the new rows from admin_metrics()", () => {
    const map = metricMap([
      { metric: "discover_seen_full", value: "12" },
      { metric: "discover_visits_entered_full", value: 2 },
    ])
    expect(map.discover_seen_full).toBe(12)
    expect(map.discover_seen_standard).toBe(0)
    expect(map.discover_visits_entered_full).toBe(2)
  })
})
