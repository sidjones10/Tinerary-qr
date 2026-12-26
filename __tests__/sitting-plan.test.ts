import { describe, expect, it } from "vitest"
import { MISSING_BUTTON, MISSING_LINE, parseMissing, sittingHref, sittingTail, toSittingPlan } from "@/lib/sitting-plan"

/** Story 117: the words on the card, and where its button goes. */
const row = { id: "d1", source: "draft", slug: null, title: "Lake Weekend", kind: "trip", missing: "stops" }

describe("the plan left sitting", () => {
  it("says what is missing, in Sid's words", () => {
    expect(MISSING_LINE).toEqual({ stops: "no stops yet.", date: "no date yet.", people: "nobody’s on it yet." })
    expect(MISSING_BUTTON).toEqual({ stops: "add a stop", date: "add a date", people: "add people" })
  })

  it("only calls a draft a draft", () => {
    expect(sittingTail({ source: "draft" })).toBe("is still a draft.")
    expect(sittingTail({ source: "plan" })).not.toContain("draft")
  })

  it("opens at the missing part", () => {
    expect(sittingHref(toSittingPlan([row])!)).toBe("/start/plan?draft=d1&at=stops")
    expect(sittingHref({ id: "p1", source: "plan", slug: "lake", missing: "people" })).toBe("/p/lake?add=1")
  })

  it("shows nothing when there is no plan, or the answer isn't one it knows", () => {
    for (const data of [null, undefined, [], {}, [{ ...row, missing: "vibes" }], [{ ...row, title: "" }]]) expect(toSittingPlan(data)).toBeNull()
    expect(parseMissing("photos")).toBeNull()
  })
})
