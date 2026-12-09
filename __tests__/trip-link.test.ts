import { describe, expect, it } from "vitest"
import { isTripSlug, tripPath, tripUrl } from "@/lib/trip-link"
import { canonicalTripUrl } from "@/lib/trip-share"

const ID = "1a2b3c4d-0000-4000-8000-000000000000"

describe("short links", () => {
  it("uses /p/<slug> when the slug is known", () => {
    expect(tripPath({ id: ID, slug: "austin-in-a-weekend" })).toBe("/p/austin-in-a-weekend")
    expect(tripUrl({ id: ID, slug: "3-days-in-nyc" }, "https://tinerary.com/")).toBe("https://tinerary.com/p/3-days-in-nyc")
  })

  it("falls back to /event/<id>, which redirects, when there is no slug", () => {
    expect(tripPath({ id: ID })).toBe(`/event/${ID}`)
    expect(tripPath({ id: ID, slug: null })).toBe(`/event/${ID}`)
  })

  it("never builds a path from something that is not a slug", () => {
    for (const bad of ["", "Has Spaces", "UPPER", "a/b", "../admin", "-lead", "trail-", "a--b", "x".repeat(65)]) {
      expect(isTripSlug(bad), bad).toBe(false)
      expect(tripPath({ id: ID, slug: bad })).toBe(`/event/${ID}`)
    }
    for (const good of ["trip", "girls-night", "3-days-in-nyc", "austin-weekend-7k2m"]) {
      expect(isTripSlug(good), good).toBe(true)
    }
  })

  it("is what copy link, share and previews hand out", () => {
    expect(canonicalTripUrl(ID, "https://tinerary.com", "girls-night")).toBe("https://tinerary.com/p/girls-night")
    expect(canonicalTripUrl(ID, "https://tinerary.com")).toBe(`https://tinerary.com/event/${ID}`)
  })
})
