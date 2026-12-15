import { describe, expect, it } from "vitest"
import { fullSequence, fullStep, isSideways, lockAxis, nearEdge, readFresh, showsPlaceStep, standardStep, swipeHintText, writeFresh } from "@/lib/side-swipe"

/** Story 107: swipe left on a discover card for the place, then the plan. */

describe("standard discover", () => {
  it("a place with 3 plans: two left swipes end on the plan page, two right swipes return", () => {
    expect(standardStep("left", { inPlace: false, others: 2 })).toBe("enter_place")
    expect(standardStep("left", { inPlace: true, others: 2 })).toBe("open")
    expect(standardStep("right", { inPlace: true, others: 2 })).toBe("leave_place")
    expect(standardStep("right", { inPlace: false, others: 2 })).toBeNull()
  })

  it("a place with 1 plan has no place step: the first swipe left opens the plan", () => {
    expect(standardStep("left", { inPlace: false, others: 0 })).toBe("open")
  })
})

describe("full screen", () => {
  const walk = (photos: number, others: number, inPlace = false) => {
    const count = photos + 1
    const seen: string[] = []
    let at = 0
    let place = inPlace
    for (let i = 0; i < 10; i++) {
      const step = fullStep("left", { at, count, inPlace: place, others, entered: false })
      if (step === "panel") {
        at += 1
        seen.push(at === count - 1 ? "plan" : "photo")
      } else if (step === "enter_place") {
        place = true
        seen.push("place")
      } else {
        seen.push(step ?? "nothing")
        break
      }
    }
    return seen
  }

  it("a plan with 2 photos in a place with 3 plans: photo, photo, plan card, place mode, plan page", () => {
    // Starting on photo 1, the left swipes go to photo 2, the plan card, the place, then open.
    expect(walk(2, 2)).toEqual(["photo", "plan", "place", "open"])
    expect(fullSequence({ photos: 2, inPlace: false, others: 2 })).toEqual(["photo", "photo", "plan", "place", "open"])
  })

  it("a place with 1 plan: no place step", () => {
    expect(walk(2, 0)).toEqual(["photo", "plan", "open"])
    expect(fullSequence({ photos: 0, inPlace: false, others: 0 })).toEqual(["plan", "open"])
    expect(showsPlaceStep({ inPlace: false, others: 0 })).toBe(false)
  })

  it("inside place mode other plans go photos, plan card, then open", () => {
    expect(walk(1, 2, true)).toEqual(["plan", "open"])
    expect(showsPlaceStep({ inPlace: true, others: 2 })).toBe(false)
  })

  it("swipe right undoes in reverse", () => {
    // The plan it was entered from opens on its plan card: right goes back out of the place.
    expect(fullStep("right", { at: 2, count: 3, inPlace: true, others: 2, entered: true })).toBe("leave_place")
    // Back in the everything feed on the plan card: right goes to the photos.
    expect(fullStep("right", { at: 2, count: 3, inPlace: false, others: 2, entered: false })).toBe("panel")
    expect(fullStep("right", { at: 0, count: 3, inPlace: false, others: 2, entered: false })).toBeNull()
    // Another plan in the place, on its first panel: back out of the place.
    expect(fullStep("right", { at: 0, count: 3, inPlace: true, others: 2, entered: false })).toBe("leave_place")
    expect(fullStep("right", { at: 1, count: 3, inPlace: true, others: 2, entered: false })).toBe("panel")
  })

  it("a plan with no photo is one panel: the plan step comes straight away", () => {
    expect(fullStep("left", { at: 0, count: 1, inPlace: false, others: 2, entered: false })).toBe("enter_place")
    expect(fullStep("left", { at: 0, count: 1, inPlace: false, others: 0, entered: false })).toBe("open")
  })
})

describe("what counts as a sideways swipe", () => {
  it("a vertical scroll that drifts sideways changes nothing", () => {
    expect(isSideways(70, 200)).toBe(false)
    expect(lockAxis(4, 14)).toBe("y")
    expect(isSideways(40, 2)).toBe(false)
    expect(isSideways(-160, 4)).toBe(true)
    expect(isSideways(90, 70)).toBe(false)
    expect(lockAxis(3, 3)).toBeNull()
    expect(lockAxis(-30, 6)).toBe("x")
  })

  it("the outer edges belong to the phone's back gesture", () => {
    expect(nearEdge(10, 375)).toBe(true)
    expect(nearEdge(365, 375)).toBe(true)
    expect(nearEdge(180, 375)).toBe(false)
  })
})

describe("notes that expire", () => {
  it("are read back while fresh, and not after", () => {
    const map = new Map<string, string>()
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    writeFresh(store, "k", "plan-1", 1000)
    expect(readFresh(store, "k", 2000)).toBe("plan-1")
    expect(readFresh(store, "k", 1000 + 31 * 60_000)).toBeNull()
    expect(readFresh(null, "k")).toBeNull()
  })
})

it("the hint's words", () => {
  expect(swipeHintText("lisbon")).toBe("swipe left for more lisbon")
})
