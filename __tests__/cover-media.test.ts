/**
 * Story 66: discover cards lead with the owner's photos.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  coverPanels,
  coverPath,
  fitWithin,
  groupCoverMedia,
  moveItem,
  panelAt,
  reportOutcome,
  reportedLine,
  REPORT_REASONS,
  COVER_COPY,
} from "@/lib/cover-media"

const root = join(__dirname, "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

describe("cover media on a card", () => {
  const rows = [
    { itinerary_id: "a", url: "a2.jpg", position: 1 },
    { itinerary_id: "a", url: "a1.jpg", position: 0 },
    { itinerary_id: "b", url: "b1.jpg", position: 0, under_review: true },
    { itinerary_id: "c", url: "c1.mp4", position: 0, kind: "video" },
    { itinerary_id: "d", url: "d1", position: 0 },
    { itinerary_id: "d", url: "d2", position: 1 },
    { itinerary_id: "d", url: "d3", position: 2 },
    { itinerary_id: "d", url: "d4", position: 3 },
  ]
  it("keeps the owner's order and leaves out media under review, video (phase two) and anything past 3", () => {
    const grouped = groupCoverMedia(rows)
    expect(grouped.get("a")!.map((m) => m.url)).toEqual(["a1.jpg", "a2.jpg"])
    expect(grouped.has("b")).toBe(false)
    expect(grouped.has("c")).toBe(false)
    expect(grouped.get("d")).toHaveLength(3)
  })

  it("photos come first, the plan is always the last panel", () => {
    const panels = coverPanels([{ url: "1", kind: "photo" }, { url: "2", kind: "photo" }], "trip")
    expect(panels.map((p) => p.type)).toEqual(["media", "media", "plan"])
    expect(panels.map((p) => p.label)).toEqual(["photo 1 of 2", "photo 2 of 2", "the trip"])
  })

  it("a card with no cover media has one panel: the plan", () => {
    expect(coverPanels([], "event")).toEqual([{ type: "plan", index: 0, label: "the event" }])
    expect(coverPanels(undefined, "trip")).toHaveLength(1)
  })

  it("works out which panel is on screen", () => {
    expect(panelAt(0, 375, 4)).toBe(0)
    expect(panelAt(380, 375, 4)).toBe(1)
    expect(panelAt(10_000, 375, 4)).toBe(3)
    expect(panelAt(100, 0, 4)).toBe(0)
  })
})

describe("the owner's cover page", () => {
  it("resizes so the longest side is 2000px, and never enlarges", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3000, 6000)).toEqual({ width: 1000, height: 2000 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it("moves a photo up and down, and ignores a move off the end", () => {
    expect(moveItem(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"])
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"])
    const list = ["a", "b"]
    expect(moveItem(list, 0, -1)).toBe(list)
  })

  it("puts files in the trip's own folder", () => {
    expect(coverPath("trip-1", "abc", "JPG")).toBe("trip-1/abc.jpg")
    expect(coverPath("trip-1", "abc", "../x")).toBe("trip-1/abc.x")
  })

  it("labels cover media as public and separate from the group album", () => {
    expect(COVER_COPY.publicLabel).toBe("public. shown on discover.")
    expect(COVER_COPY.albumNote).toMatch(/separate from the group photos/)
  })
})

describe("reporting a card", () => {
  it("uses the reasons the report API accepts, in lowercase", () => {
    const route = read("app/api/itineraries/[id]/report/route.ts")
    for (const reason of REPORT_REASONS) {
      expect(route).toContain(`"${reason.value}"`)
      expect(reason.label).toBe(reason.label.toLowerCase())
    }
  })
  it("says the photos are off discover only when there were photos", () => {
    expect(reportedLine(true)).toMatch(/photos are off discover/)
    expect(reportedLine(false)).not.toMatch(/photos/)
  })
  it("reads the API's answer", () => {
    expect(reportOutcome(200)).toBe("sent")
    expect(reportOutcome(409)).toBe("already")
    expect(reportOutcome(401)).toBe("sign-in")
    expect(reportOutcome(500)).toBe("failed")
  })
})

describe("wiring", () => {
  it("discover loads cover media with the cards, from the table that hides reported media", () => {
    const data = read("lib/discover-data.ts")
    expect(data).toMatch(/itinerary_cover_media/)
    expect(data).toMatch(/groupCoverMedia/)
  })
  it("discover's full screen (story 101) and the home following tab draw a card with cover media as panels", () => {
    expect(read("components/discover/full-screen.tsx")).toMatch(/fullPanels\(card\)/)
    expect(read("components/home/home-feed.tsx")).toMatch(/<MediaCard/)
  })
  it("deleting a trip deletes its cover media files", () => {
    expect(read("app/api/trips/[id]/route.ts")).toMatch(/cover-media|COVER_BUCKET/)
  })
  it("every public card has a labelled report action", () => {
    expect(read("components/discover/discover-card.tsx")).toMatch(/<ReportButton/)
    expect(read("components/discover/media-card.tsx")).toMatch(/<ReportButton/)
  })
})
