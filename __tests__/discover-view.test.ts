/**
 * Story 68b: two ways to look at discover, "plans" and "photos".
 * One feed, two card presentations. These are the pure rules behind it.
 */
import { describe, expect, it } from "vitest"
import {
  DEFAULT_VIEW,
  DISCOVER_VIEWS,
  mediaLabel,
  parseView,
  pickView,
  planCover,
  readDeviceView,
  slideFor,
  withView,
  writeDeviceView,
} from "@/lib/discover-view"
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

describe("the two views", () => {
  it("are labelled with words, plans first, and plans is the default", () => {
    expect(DISCOVER_VIEWS.map((v) => v.label)).toEqual(["plans", "photos"])
    expect(DEFAULT_VIEW).toBe("plans")
  })

  it("only accept the two known values", () => {
    expect(parseView("photos")).toBe("photos")
    expect(parseView("plans")).toBe("plans")
    expect(parseView("PHOTOS")).toBe("photos")
    expect(parseView("grid")).toBeNull()
    expect(parseView(null)).toBeNull()
    expect(parseView(undefined)).toBeNull()
  })
})

describe("which view a person sees", () => {
  it("a shared link opens the way it was shared", () => {
    expect(pickView({ url: "photos", account: "plans", device: "plans" })).toBe("photos")
    expect(pickView({ url: "plans", account: "photos", device: "photos" })).toBe("plans")
  })
  it("signed in, the account setting wins over the device", () => {
    expect(pickView({ url: null, account: "photos", device: "plans" })).toBe("photos")
  })
  it("signed out, the device remembers", () => {
    expect(pickView({ url: null, account: null, device: "photos" })).toBe("photos")
  })
  it("with nothing chosen anywhere, plans", () => {
    expect(pickView({ url: null, account: null, device: null })).toBe("plans")
  })
})

describe("the view in the URL", () => {
  it("photos adds ?view=photos and keeps every other param, place included", () => {
    expect(withView("?place=amsterdam", "photos")).toBe("?place=amsterdam&view=photos")
  })
  it("plans, the default, leaves view out of the link", () => {
    expect(withView("?place=amsterdam&view=photos", "plans")).toBe("?place=amsterdam")
    expect(withView("?view=photos", "plans")).toBe("")
  })
})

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
    writeDeviceView(s, "photos")
    expect(readDeviceView(s)).toBe("photos")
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
    expect(() => writeDeviceView(broken, "photos")).not.toThrow()
    expect(readDeviceView(null)).toBeNull()
  })
})

describe("what each slide shows", () => {
  it("photos view shows the media card only when there is cover media, so there is never an empty panel", () => {
    expect(slideFor("photos", card({ coverMedia: photos(2) }))).toBe("media")
    expect(slideFor("photos", card())).toBe("plan")
    expect(slideFor("photos", card({ coverMedia: [] }))).toBe("plan")
  })
  it("plans view always shows the plan card", () => {
    expect(slideFor("plans", card({ coverMedia: photos(3) }))).toBe("plan")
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
  it("labels how much there is to see", () => {
    expect(mediaLabel(card({ coverMedia: photos(3) }))).toBe("3 photos")
    expect(mediaLabel(card({ coverMedia: photos(1) }))).toBe("1 photo")
    expect(mediaLabel(card({ coverMedia: [{ url: "/v.mp4", kind: "video" }] }))).toBe("1 video")
    expect(mediaLabel(card())).toBeNull()
  })
})

describe("the admin weekly report counts each view", async () => {
  const { DISCOVER_VIEW_ROWS, DISCOVER_SWITCH_METRICS, metricMap } = await import("@/lib/admin-metrics")
  it("has cards seen, opens, saves and steals for plans and for photos", () => {
    expect(DISCOVER_VIEW_ROWS.map((r) => r.label)).toEqual(["cards seen", "opens", "saves", "steals"])
    for (const row of DISCOVER_VIEW_ROWS) {
      expect(row.plans).toMatch(/_plans$/)
      expect(row.photos).toMatch(/_photos$/)
      expect(row.help.length).toBeGreaterThan(10)
    }
  })
  it("counts people who switch views and people who switch back", () => {
    expect(DISCOVER_SWITCH_METRICS.map((m) => m.key)).toEqual(["discover_view_switchers", "discover_view_switched_back"])
  })
  it("reads the new rows from admin_metrics()", () => {
    const map = metricMap([
      { metric: "discover_seen_photos", value: "12" },
      { metric: "discover_view_switched_back", value: 2 },
    ])
    expect(map.discover_seen_photos).toBe(12)
    expect(map.discover_seen_plans).toBe(0)
    expect(map.discover_view_switched_back).toBe(2)
  })
})
