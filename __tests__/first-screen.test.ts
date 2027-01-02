import { describe, expect, it } from "vitest"
import { chooseScreen, featuredFirst, homeCity, isOpening, nearFirst, nearNote, toOpening, type Opening } from "@/lib/first-screen"
import { daysUntil } from "@/lib/trip-dates"
import { stealsPerVisit } from "@/lib/admin-metrics"

/** Story 119: what opens first. */
const opening = (over: Partial<Opening> = {}): Opening => ({ openOn: "discover", plan: null, eventPlaces: [], tripPlaces: [], ...over })
const PLAN = { id: "p1", slug: "lake" }

describe("which screen opens", () => {
  it("full-screen discover for anyone who hasn't picked, plan or no plan", () => {
    const row = { open_on: null, plan_id: "p1", plan_slug: "lake", event_places: [], trip_places: [] }
    expect(chooseScreen(toOpening([row]), 0)).toEqual({ screen: "discover", href: "/discover?view=full" })
    expect(chooseScreen(toOpening([{ ...row, plan_id: null }]), 0).screen).toBe("discover")
  })
  it("what they picked wins: whatever's next is the soonest plan, else discover", () => {
    const next = toOpening([{ open_on: "next", plan_id: "p1", plan_slug: "lake", event_places: [], trip_places: [] }])
    expect(chooseScreen(next, 0)).toEqual({ screen: "plan", href: "/p/lake" })
    expect(chooseScreen(opening({ openOn: "next" }), 0).screen).toBe("discover")
    expect(chooseScreen(opening({ openOn: "plans" }), 0)).toEqual({ screen: "my plans", href: null })
  })
  it("a plan waiting to be confirmed is shown first, whatever the setting", () => {
    expect(chooseScreen(opening({ plan: PLAN, openOn: "next" }), 1).href).toBeNull()
    expect(chooseScreen(opening({ openOn: "discover" }), 2).href).toBeNull()
  })
  it("home, as before, when the answer isn't known", () => {
    expect(chooseScreen(null, 0)).toEqual({ screen: "my plans", href: null })
    for (const bad of [null, [], undefined, [{ open_on: null }].slice(1)]) expect(toOpening(bad)).toBeNull()
  })
  it("reads the database's row", () => {
    expect(toOpening([{ open_on: "nope", plan_id: "p1", plan_slug: null, event_places: ["Austin, TX"], trip_places: null }])).toEqual({
      openOn: "discover", plan: { id: "p1", slug: null }, eventPlaces: ["Austin, TX"], tripPlaces: [],
    })
  })
})

describe("opening the app, not moving around in it", () => {
  it("is loading the front page or home, or signing in with nowhere else to go", () => {
    for (const path of ["/", "/dashboard", "/?utm_source=ig"]) expect(isOpening(path, "navigate")).toBe(true)
    for (const path of ["/auth", "/auth?redirectTo=%2Fdashboard"]) expect(isOpening(path, "reload")).toBe(true)
  })
  it("isn't a refresh, the back button, or home tapped from somewhere else", () => {
    expect(isOpening("/", "reload")).toBe(false)
    expect(isOpening("/", "back_forward")).toBe(false)
    for (const path of ["/p/lake", "/discover", "/auth?redirectTo=%2Fnotifications", "/settings"]) expect(isOpening(path, "navigate")).toBe(false)
  })
})

describe("their city", () => {
  const central = { timeZone: "America/Chicago", locale: "en-US" }
  it("comes from nights out before trips, the most common one, newest on a tie", () => {
    expect(homeCity(opening({ eventPlaces: ["Austin, TX", "San Antonio, TX", "san antonio"], tripPlaces: ["Oaxaca", "Oaxaca", "Oaxaca", "Oaxaca"] }), central)).toMatchObject({ key: { town: "san antonio", region: "texas" }, from: "plans" })
    expect(homeCity(opening({ eventPlaces: ["Austin, TX", "Dallas, TX"] }), central)?.key.town).toBe("austin")
    expect(homeCity(opening({ tripPlaces: ["Miami, FL"] }), central)?.key.town).toBe("miami")
  })
  it("else from the browser's region: san antonio in the US on central time, nowhere else", () => {
    expect(homeCity(opening(), central)).toMatchObject({ key: { town: "san antonio", region: "texas" }, from: "region" })
    expect(homeCity(opening(), { timeZone: "America/New_York", locale: "en-US" })).toBeNull()
    expect(homeCity(opening(), { timeZone: "America/Chicago", locale: "es-MX" })).toBeNull()
    expect(homeCity(opening(), { timeZone: "Europe/Paris", locale: "fr-FR" })).toBeNull()
  })
  it("says where it came from in settings, and never claims a location", () => {
    expect(nearNote(homeCity(opening({ eventPlaces: ["San Antonio, TX"] }), central))).toBe("discover opens on a plan for san antonio when there is one. we use the city from your plans, never your location.")
    expect(nearNote(homeCity(opening(), central))).toContain("time zone")
    expect(nearNote(null)).toContain("never your location")
  })
})

describe("the first card", () => {
  const card = (id: string, location: string | null, author = "x") => ({ id, location, author: { id: author } })
  const CARDS = [card("a", "Lisbon"), card("mine", "San Antonio, TX", "me"), card("b", "San Antonio, TX"), card("c", "San Antonio, TX")]
  const sa = { town: "san antonio", region: "texas" }
  it("is the best-ranked plan for their city that isn't their own; the rest keep their order", () => {
    const out = nearFirst(CARDS, sa, "me")
    expect(out.cards.map((c) => c.id)).toEqual(["b", "a", "mine", "c"])
    expect(out.nearId).toBe("b")
  })
  it("is discover's own first card, with no label, when there is none or no city", () => {
    for (const key of [{ town: "boise", region: null }, null]) expect(nearFirst(CARDS, key, "me")).toEqual({ cards: CARDS, nearId: null })
  })
  it("from the homepage, its featured plans lead, in its order", () => {
    expect(featuredFirst(CARDS, ["c", "gone", "a"]).map((c) => c.id)).toEqual(["c", "a", "mine", "b"])
  })
})

describe("in [n] days", () => {
  it("counts whole days, always in days", () => {
    const on = (start: string | null, end: string | null = null, tbd = false) => daysUntil(start, end, "2027-01-10", tbd)
    expect(on("2027-01-16")).toBe("in 6 days")
    expect(on("2027-03-01")).toBe("in 50 days")
    expect(on("2027-01-11")).toBe("tomorrow")
    expect(on("2027-01-10")).toBe("today")
    expect(on("2027-01-08", "2027-01-12")).toBe("happening now")
    expect(on("2027-01-08", "2027-01-09")).toBe("")
    expect(on(null)).toBe("")
    expect(on("2027-01-16", null, true)).toBe("")
  })
})

it("steals per discover visit keeps small numbers visible", () => {
  expect(stealsPerVisit({ discover_stolen_standard: 1, discover_stolen_full: 1, discover_visits: 81 })).toBe("0.02")
  expect(stealsPerVisit({ discover_stolen_standard: 0, discover_stolen_full: 0, discover_visits: 81 })).toBe("0")
  expect(stealsPerVisit({ discover_stolen_standard: 0, discover_stolen_full: 0, discover_visits: 0 })).toBe("–")
})
