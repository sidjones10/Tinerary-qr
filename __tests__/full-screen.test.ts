/**
 * Story 101: discover's full-screen mode, the pure rules.
 */
import { describe, expect, it } from "vitest"
import { fitSize, fullPanels, placeLengthParts, pullLeaves } from "@/lib/full-screen"
import { parseView, pickView, withView } from "@/lib/discover-view"

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `/p${i}.jpg`, kind: "photo" as const }))

describe("panels", () => {
  it("3 cover photos: 4 panels, the photos in order then the plan card", () => {
    const panels = fullPanels({ coverMedia: photos(3), kind: "trip" })
    expect(panels.map((p) => p.type)).toEqual(["photo", "photo", "photo", "plan"])
    expect(panels.map((p) => (p.type === "photo" ? p.media.url : null))).toEqual(["/p0.jpg", "/p1.jpg", "/p2.jpg", null])
  })
  it("no cover photo: one gradient panel", () => {
    expect(fullPanels({ coverMedia: [], kind: "trip" }).map((p) => p.type)).toEqual(["gradient"])
    expect(fullPanels({ coverMedia: undefined, kind: "event" }).map((p) => p.type)).toEqual(["gradient"])
  })
})

describe("place and length", () => {
  it("a dated trip: place as typed, then its days", () => {
    expect(placeLengthParts({ location: "new orleans, louisiana", kind: "trip", startDate: "2027-05-02", endDate: "2027-05-04", dateTbd: false })).toEqual({
      place: "new orleans",
      length: "3 days",
    })
  })
  it("no dates: the date line instead", () => {
    expect(placeLengthParts({ location: "lisbon", kind: "trip", startDate: null, endDate: null, dateTbd: true }).length).toBe("no date yet")
  })
})

describe("pulling down", () => {
  it("on the third plan it does not leave (the feed goes to the second)", () => {
    expect(pullLeaves({ fromHandle: false, startedAtTop: false, dx: 0, dy: 400 })).toBe(false)
  })
  it("from the first plan, or by the handle on any plan, it leaves", () => {
    expect(pullLeaves({ fromHandle: false, startedAtTop: true, dx: 0, dy: 200 })).toBe(true)
    expect(pullLeaves({ fromHandle: true, startedAtTop: false, dx: 10, dy: 200 })).toBe(true)
  })
  it("a short pull or a sideways swipe does not", () => {
    expect(pullLeaves({ fromHandle: true, startedAtTop: true, dx: 0, dy: 30 })).toBe(false)
    expect(pullLeaves({ fromHandle: false, startedAtTop: true, dx: 300, dy: 120 })).toBe(false)
  })
})

describe("the large place name", () => {
  it("is as large as fits", () => {
    expect(fitSize((s) => s <= 41)).toBe(41)
    expect(fitSize(() => true)).toBe(76)
    expect(fitSize(() => false)).toBe(24)
  })
})

describe("the view in the link and on the device", () => {
  it("?view=full is full screen; standard is the default and left out of the link", () => {
    expect(parseView("full")).toBe("full")
    expect(parseView("standard")).toBe("standard")
    expect(parseView("nope")).toBeNull()
    expect(withView("?place=lisbon", "full")).toBe("?place=lisbon&view=full")
    expect(withView("?view=full&place=lisbon", "standard")).toBe("?place=lisbon")
    expect(pickView({ url: null, account: null, device: null })).toBe("standard")
  })
  it("story 68b's photos choice opens standard, not full screen", () => {
    expect(parseView("photos")).toBe("standard")
    expect(parseView("plans")).toBe("standard")
  })
})
