/**
 * Story 67: the discover loop. Swipe into a plan, then scroll the same place.
 *
 * Pure parts: how two typed places are matched, which plans place mode
 * shows and in what order, and the ?place= link that keeps back, refresh and
 * sharing working.
 */
import { describe, expect, it } from "vitest"
import { placeKey, samePlace } from "@/lib/place-key"
import { placeFeed, placeCount, placeLabel } from "@/lib/discover-place"
import { discoverHref, readDiscoverParams } from "@/lib/discover-url"
import type { DiscoverCardData } from "@/lib/discover"

describe("placeKey: a normalised town, with a state or country when one is typed", () => {
  it.each([
    ["Amsterdam", "amsterdam", null],
    ["amsterdam", "amsterdam", null],
    ["Amsterdam, Netherlands", "amsterdam", "netherlands"],
    ["  AMSTERDAM ,  the Netherlands ", "amsterdam", "netherlands"],
    ["nyc", "new york", null],
    ["New York", "new york", null],
    ["New York City", "new york", null],
    ["new york city, NY", "new york", "new york"],
    ["Manhattan, New York", "new york", "new york"],
    ["Austin, TX", "austin", "texas"],
    ["Austin, Texas", "austin", "texas"],
    ["Austin, Texas, USA", "austin", "texas"],
    ["500 Main St, Marfa, TX", "marfa", "texas"],
    ["Montréal", "montreal", null],
    ["St. Louis, MO", "saint louis", "missouri"],
    ["Washington, DC", "washington d.c.", null],
    ["Lisbon, Portugal", "lisbon", "portugal"],
    ["London, UK", "london", "united kingdom"],
    ["London, United Kingdom", "london", "united kingdom"],
    ["Paris, France", "paris", "france"],
    ["Paris, TX", "paris", "texas"],
  ])("%s", (typed, town, region) => {
    expect(placeKey(typed)).toEqual({ town, region })
  })

  it("has no key without a place", () => {
    expect(placeKey(null)).toBeNull()
    expect(placeKey("")).toBeNull()
    expect(placeKey("   ,  ")).toBeNull()
  })
})

describe("samePlace", () => {
  const same = (a: string, b: string) => samePlace(placeKey(a), placeKey(b))
  it("lands nyc, new york and new york city together", () => {
    expect(same("nyc", "new york")).toBe(true)
    expect(same("new york city", "New York, NY")).toBe(true)
    expect(same("Manhattan", "nyc")).toBe(true)
  })
  it("matches when only one side names a state or country", () => {
    expect(same("Amsterdam", "Amsterdam, Netherlands")).toBe(true)
    expect(same("Austin", "Austin, TX")).toBe(true)
  })
  it("keeps towns apart when both name a different state or country", () => {
    expect(same("Paris, France", "Paris, TX")).toBe(false)
    expect(same("Portland, OR", "Portland, Maine")).toBe(false)
  })
  it("never matches a plan with no place", () => {
    expect(samePlace(placeKey(null), placeKey("Amsterdam"))).toBe(false)
    expect(samePlace(placeKey(null), placeKey(null))).toBe(false)
  })
})

function card(id: string, location: string | null, kind: "trip" | "event" = "trip"): DiscoverCardData {
  return {
    id,
    slug: id,
    title: `plan ${id}`,
    kind,
    startDate: null,
    endDate: null,
    dateTbd: true,
    location,
    imageUrl: null,
    author: { id: "a", name: "maya", avatarUrl: null },
    steals: 0,
    saves: 0,
    saved: false,
    stopCount: 3,
    firstStops: ["a", "b", "c"],
  }
}

describe("placeFeed: the plans place mode scrolls through", () => {
  // In the ranked order discover_cards gives.
  const all = [
    card("ams-1", "Amsterdam"),
    card("lis-1", "Lisbon"),
    card("ams-2", "amsterdam, netherlands"),
    card("nyc-1", "nyc"),
    card("ams-3", "Amsterdam", "event"),
    card("nyc-2", "New York City"),
    card("ams-2", "amsterdam, netherlands"), // the same plan twice from the server
    card("none", null),
  ]

  it("starts with the plan entered from, then the others for that place in ranked order", () => {
    const feed = placeFeed(all, "ams-2", "all")
    expect(feed.map((c) => c.id)).toEqual(["ams-2", "ams-1", "ams-3"])
  })

  it("never shows a plan twice, and never the one entered from again", () => {
    const ids = placeFeed(all, "ams-2", "all").map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.filter((id) => id === "ams-2")).toHaveLength(1)
  })

  it("lands nyc and new york city together", () => {
    expect(placeFeed(all, "nyc-2", "all").map((c) => c.id)).toEqual(["nyc-2", "nyc-1"])
  })

  it("keeps the trips / events filter, but always keeps the plan entered from", () => {
    expect(placeFeed(all, "ams-1", "trip").map((c) => c.id)).toEqual(["ams-1", "ams-2"])
    expect(placeFeed(all, "ams-3", "trip").map((c) => c.id)).toEqual(["ams-3", "ams-1", "ams-2"])
  })

  it("is empty for a plan with no place, or one that isn't loaded", () => {
    expect(placeFeed(all, "none", "all")).toEqual([])
    expect(placeFeed(all, "missing", "all")).toEqual([])
  })

  it("counts every plan for the place, the entered one included", () => {
    expect(placeCount(all, all[0])).toBe(3)
    expect(placeCount(all, all[1])).toBe(1)
    expect(placeCount(all, all[7])).toBe(0)
  })

  it("names the place as the plan's owner typed it", () => {
    expect(placeLabel(card("x", "Amsterdam, Netherlands"))).toBe("Amsterdam")
    expect(placeLabel(card("x", "nyc"))).toBe("nyc")
    expect(placeLabel(card("x", null))).toBe("")
  })
})

describe("the ?place= link", () => {
  it("reads the place and the plan it was entered from", () => {
    expect(readDiscoverParams(new URLSearchParams("place=amsterdam&from=abc"))).toEqual({ place: "amsterdam", from: "abc" })
    expect(readDiscoverParams(new URLSearchParams(""))).toEqual({ place: null, from: null })
    expect(readDiscoverParams(new URLSearchParams("place=%20"))).toEqual({ place: null, from: null })
  })

  it("enters place mode with a readable place, keeping every other param", () => {
    const href = discoverHref("/discover", new URLSearchParams("view=photos"), { place: "new york", from: "abc" })
    expect(href).toBe("/discover?view=photos&place=new-york&from=abc")
  })

  it("leaves place mode, keeping every other param", () => {
    expect(discoverHref("/discover", new URLSearchParams("view=photos&place=amsterdam&from=abc"), { place: null })).toBe(
      "/discover?view=photos",
    )
    expect(discoverHref("/dashboard", new URLSearchParams("tab=discover&place=amsterdam&from=x"), { place: null })).toBe(
      "/dashboard?tab=discover",
    )
    expect(discoverHref("/discover", new URLSearchParams("place=amsterdam"), { place: null })).toBe("/discover")
  })
})
