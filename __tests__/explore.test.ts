import { readFileSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import { EXPLORE, SIGNED_IN_MENU, isCurrent } from "@/lib/app-nav"
import {
  EXPLORE_COPY,
  INTERESTS,
  countWords,
  interestBySlug,
  interestTrips,
  interestsWithTrips,
  liveDeals,
  placeName,
  placeTrips,
  popularPlaces,
  resultsTitle,
  searchTrips,
  toExploreTrip,
  type ExploreTrip,
} from "@/lib/explore"
import { DEALS_ENABLED, isPhase2Route } from "@/lib/phase2"

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8")

const trip = (over: Partial<ExploreTrip>): ExploreTrip => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  title: "",
  kind: "trip",
  location: null,
  stops: [],
  categories: [],
  ...over,
})

const TRIPS = [
  trip({ id: "nyc", title: "3 days in NYC", location: "New York, NY", stops: ["Airport", "Battery Park", "Brunch at Sadelle's"] }),
  trip({ id: "nyc2", title: "Broadway weekend", location: "500 W 43rd St, New York, NY", stops: ["Hamilton", "Late dinner"] }),
  trip({ id: "sa", title: "Sunday taco crawl", kind: "event", location: "San Antonio, TX", stops: ["La Gloria", "Garcia's"] }),
  trip({ id: "bb", title: "Big Bend", location: "Big Bend National Park, TX", stops: ["Lost Mine Trail", "Hot springs"] }),
  trip({ id: "none", title: "Somewhere", stops: ["a stop"] }),
]

describe("explore is in the menu and open to everyone", () => {
  it("sits between discover and saved", () => {
    const labels = SIGNED_IN_MENU[0].map((item) => item.label)
    expect(labels.indexOf("explore")).toBe(labels.indexOf("discover") + 1)
    expect(labels.indexOf("saved")).toBe(labels.indexOf("explore") + 1)
    expect(EXPLORE.href).toBe("/explore")
    expect(isCurrent("/explore", EXPLORE)).toBe(true)
  })

  it("is no longer held back with the paid features", () => {
    expect(isPhase2Route("/explore")).toBe(false)
    expect(isPhase2Route("/deals")).toBe(true)
  })
})

describe("search", () => {
  it("finds by title, by place and by stop name", () => {
    expect(searchTrips(TRIPS, "taco").map((t) => t.id)).toEqual(["sa"])
    expect(searchTrips(TRIPS, "new york").map((t) => t.id)).toEqual(["nyc", "nyc2"])
    expect(searchTrips(TRIPS, "battery park").map((t) => t.id)).toEqual(["nyc"])
  })

  it("ignores case and punctuation, and needs every word", () => {
    expect(searchTrips(TRIPS, "SADELLE'S").map((t) => t.id)).toEqual(["nyc"])
    expect(searchTrips(TRIPS, "new york tacos")).toEqual([])
  })

  it("puts a title match ahead of a stop match", () => {
    const found = searchTrips([trip({ id: "stop", title: "weekend", stops: ["dinner"] }), trip({ id: "title", title: "dinner club" })], "dinner")
    expect(found.map((t) => t.id)).toEqual(["title", "stop"])
  })

  it("finds nothing for an empty search", () => {
    expect(searchTrips(TRIPS, "   ")).toEqual([])
  })
})

describe("browse by interest", () => {
  it("has the six, labelled without emoji, all lowercase", () => {
    expect(INTERESTS.map((i) => i.label)).toEqual([
      "outdoor & adventure",
      "food & drink",
      "music & nightlife",
      "arts & culture",
      "sports & fitness",
      "wellness & spa",
    ])
    for (const { label } of INTERESTS) expect(label).toMatch(/^[a-z& ]+$/)
  })

  it("matches a stored category or a whole word in the title or a stop", () => {
    const food = interestBySlug("food-drink")!
    expect(interestTrips(TRIPS, food).map((t) => t.id)).toEqual(["nyc", "nyc2", "sa"])
    expect(interestTrips([trip({ id: "tagged", title: "x", categories: ["food & drink"] })], food).map((t) => t.id)).toEqual(["tagged"])
    // "bar" is a word, not part of "barcelona".
    expect(interestTrips([trip({ title: "barcelona" })], food)).toEqual([])
  })

  it("hides an interest with nothing in it", () => {
    const shown = interestsWithTrips(TRIPS).map((x) => x.interest.slug)
    expect(shown).toContain("food-drink")
    expect(shown).toContain("outdoors")
    expect(shown).not.toContain("sports-fitness")
    expect(interestsWithTrips([])).toEqual([])
  })
})

describe("popular places", () => {
  it("counts real trips per town, most first", () => {
    const places = popularPlaces(TRIPS)
    expect(places.map((p) => [p.name, p.count])).toEqual([
      ["New York", 2],
      ["Big Bend National Park", 1],
      ["San Antonio", 1],
    ])
  })

  it("never lists a place with no trips, and skips trips with no place", () => {
    expect(popularPlaces([])).toEqual([])
    expect(popularPlaces(TRIPS).every((p) => p.count >= 1)).toBe(true)
    expect(popularPlaces([trip({ title: "x" })])).toEqual([])
  })

  it("skips a street address in front of the town", () => {
    expect(placeName("500 W 43rd St, New York, NY")).toBe("New York")
    expect(placeTrips(TRIPS, "new-york").map((t) => t.id)).toEqual(["nyc", "nyc2"])
    expect(placeTrips(TRIPS, "tokyo")).toEqual([])
  })

  it("has no hardcoded list left on the page", () => {
    const page = read("app/explore/page.tsx") + read("components/explore/explore-view.tsx") + read("lib/explore.ts")
    expect(page).not.toMatch(/POPULAR_DESTINATIONS|DEMO_DEALS|45 trips|Los Angeles|Tokyo/)
    expect(page).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it("says how many in plain words", () => {
    expect(countWords(1, 0)).toBe("1 trip")
    expect(countWords(0, 3)).toBe("3 events")
    expect(countWords(2, 2)).toBe("4 trips and events")
  })
})

describe("a hidden address stays hidden", () => {
  it("generalises the place before anything is searched or listed", () => {
    const row = { id: "a", title: "House party", location: "12 Elm St, Marfa, TX", share_precise_location: false }
    const made = toExploreTrip(row, ["snacks"])
    expect(made.location).toBe("Marfa, TX")
    expect(searchTrips([made], "elm")).toEqual([])
  })
})

describe("the words", () => {
  it("has the empty state the story asks for", () => {
    expect(EXPLORE_COPY.emptyTitle).toBe("nothing here yet")
    expect(read("components/explore/explore-view.tsx")).toContain("start something")
  })

  it("titles a grid by what was looked for", () => {
    expect(resultsTitle({ q: "tacos" })).toBe("results for “tacos”")
    expect(resultsTitle({ interest: interestBySlug("food-drink") })).toBe("food & drink")
    expect(resultsTitle({ place: "new-york" })).toBe("new york")
  })
})

describe("deals", () => {
  const deals = [
    { id: "live", end_date: "2026-12-31", business_name: "Real Cafe" },
    { id: "last-day", end_date: "2026-12-10", business_name: "Real Cafe" },
    { id: "expired", end_date: "2026-12-09", business_name: "Real Cafe" },
    { id: "no-business", end_date: "2026-12-31", business_name: null },
    { id: "no-end", end_date: null, business_name: "Real Cafe" },
  ]

  it("are off by default", () => {
    expect(DEALS_ENABLED).toBe(false)
  })

  it("never render expired, or without a real business", () => {
    expect(liveDeals(deals, "2026-12-10").map((d) => d.id)).toEqual(["live", "last-day"])
  })

  it("have no sample rows anywhere", () => {
    const code = read("components/special-deals.tsx") + read("components/explore/explore-view.tsx")
    expect(code).not.toMatch(/DEMO_DEALS|demo-\d|placeholder\.svg\?height=200&width=400.*Luxury/)
    expect(read("components/special-deals.tsx")).toContain("if (!DEALS_ENABLED")
  })
})
