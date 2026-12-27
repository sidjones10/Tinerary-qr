import { describe, expect, it } from "vitest"
import { toDiscoverCard } from "@/lib/discover"
import { tripChanges } from "@/lib/draft-store"
import { normalizeDraft, stopsToSend, type PlanDay } from "@/lib/start-flow"
import {
  addSuggested,
  firstPlanTitle,
  fromText,
  isEveryday,
  isFirstPlan,
  isWide,
  sameStopKey,
  plansForPlace,
  stopKey,
  suggestStops,
  weekdayInTitle,
  type SuggestedStopRow,
} from "@/lib/stop-suggestions"

/** Story 116: suggested stops from other people's public plans. */
const id = (n: number) => `11611611-0000-4000-8000-${String(n).padStart(12, "0")}`
const [ME, PICKS, MAYA] = [1, 2, 3].map(id)
const card = (n: number, location: string, author = PICKS, name = "tinerary picks") =>
  toDiscoverCard({ id: id(n), slug: `plan-${n}-ab12`, title: "TEST", kind: "trip", location, author_id: author, author_name: name, share_precise_location: true, stop_count: 3, first_stops: [] })
const row = (plan: number, title: string, over: Partial<SuggestedStopRow> = {}): SuggestedStopRow => ({ plan_id: id(plan), title, area: "Oaxaca", day_number: null, weekday: null, clock: null, ...over })
const days = (...lists: (string | { name: string; time: string })[][]): PlanDay[] =>
  lists.map((stops, d) => ({ id: `d${d}`, stops: stops.map((s, i) => ({ id: `s${d}${i}`, address: "", note: "", ...(typeof s === "string" ? { name: s, time: "" } : s) })) }))
// 5 march 2027 is a friday, so day 3 is sunday.
const trip = (over = {}) => ({ kind: "trip" as const, date: "2027-03-05", days: days([], [], []), ...over })
const PLANS = [card(10, "Oaxaca, Mexico"), card(11, "oaxaca", MAYA, "maya"), card(12, "Oaxaca", MAYA, "maya")]
const titles = (rows: SuggestedStopRow[], draft: Parameters<typeof suggestStops>[2] = trip()) => suggestStops(PLANS, rows, draft).map((s) => s.title)

describe("which plans", () => {
  it("uses discover's place rule, and never the person's own plan or the one being edited", () => {
    const cards = [...PLANS, card(20, "Paris, TX"), card(21, "Oaxaca", ME), card(22, "")]
    expect(plansForPlace(cards, "Oaxaca, Mexico", { userId: ME, planId: id(11) }).map((c) => c.id)).toEqual([id(10), id(12)])
    expect(plansForPlace(cards, "Paris, France", { userId: null, planId: null })).toEqual([])
    expect(plansForPlace(cards, "", { userId: null, planId: null })).toEqual([])
  })

  it("a country or state brings in every town in it, and each stop says its town", () => {
    const cards = [card(30, "San José, Costa Rica"), card(31, "San Mateo, Alajuela, Costa Rica"), card(32, "Costa Rica"), card(33, "Austin, TX"), card(34, "New York, NY"), card(35, "Buffalo, NY"), card(36, "San Mateo, CA")]
    const at = (place: string) => plansForPlace(cards, place, { userId: null, planId: null }).map((c) => c.id)
    expect(at("Costa Rica")).toEqual([id(30), id(31), id(32)])
    expect(at("costa rica ")).toEqual(at("Costa Rica"))
    expect(at("Texas")).toEqual([id(33)])
    expect(at("TX")).toEqual([id(33)])
    // The city, not the state, and not a town of another country.
    expect(at("New York")).toEqual([id(34)])
    expect(at("San Mateo, Costa Rica")).toEqual([id(31)])
    expect(at("Tamarindo, Costa Rica")).toEqual([])
    expect([isWide(cards, "Costa Rica"), isWide(cards, "New York"), isWide(cards, "San José, Costa Rica")]).toEqual([true, false, false])

    const [first, second] = suggestStops(cards.slice(0, 3), [row(30, "Mercado Central", { area: "" }), row(32, "Zip lining", { area: "" })], trip(), true)
    expect(first).toMatchObject({ title: "Mercado Central", town: "San José", area: "San José" })
    expect(second).toMatchObject({ town: "", area: "" })
  })

  it("the first plan: only when nobody has one, and not for a country that has plans in it", () => {
    expect(isFirstPlan(PLANS, "Marfa, TX")).toBe(true)
    expect(isFirstPlan(PLANS, "Oaxaca")).toBe(false)
    expect(isFirstPlan(PLANS, "Mexico")).toBe(false)
    expect(isFirstPlan(PLANS, "")).toBe(false)
    expect(firstPlanTitle("Marfa, TX")).toBe("the first Marfa plan on tinerary is yours.")
  })
})

describe("the same stop, and stops that are no help", () => {
  it("matches typing differences", () => {
    expect(stopKey("Breakfast at Boulenc")).toBe(stopKey("boulenc"))
    expect(stopKey("Itanoní")).toBe(stopKey("itanoni "))
    expect(stopKey("The Met")).toBe(stopKey("met"))
    expect(stopKey("Ball & Chain")).toBe(stopKey("ball and chain"))
  })

  it("leaves out what is on anyone's trip", () => {
    for (const t of ["Dinner", "Hotel Check In", "head home", "Get to JFK", "Check in, Marigny Airbnb", "Back to Almaty", "Eat", "recovery brunch"]) expect(isEveryday(t), t).toBe(true)
    for (const t of ["Night Market", "Mezcaloteca", "Swamp tour", "Drinks on Rainey Street", "Landmark Theatre", "Big brunch on Larimer"]) expect(isEveryday(t), t).toBe(false)
  })

  it("leaves out errands, and keeps places that only mention the drive", () => {
    for (const errand of ["Pick up the car in San José", "Return van, fly home", "Land at MSY, pick up van", "Drive from SJO to San Mateo", "Back toward the airport", "Coffee + gas in Portland", "Groceries in Oakdale", "Long breakfast, then the drive back", "Sleeper bus to Hà Giang", "Check into a cabin on the creek"])
      expect(isEveryday(errand), errand).toBe(true)
    for (const real of ["Whataburger on the drive home", "Zilker Park before the drive home", "Train to Ella", "Ross Maxwell Scenic Drive", "Hays Street Bridge at sunset", "Strawberry stands on the way down", "Vegas neon museum"])
      expect(isEveryday(real), real).toBe(false)
  })

  it("puts one place typed two ways together, and keeps different ones apart", () => {
    for (const [a, b] of [["Carara National Park", "Carara National Park at opening"], ["South Pointe Park", "South Pointe Park at sunset"], ["Orotina fruit stands", "Fruit stands in Orotina"], ["Tunnel View", "Sunset at Tunnel View again"], ["Frenchmen Street music", "Live music on Frenchmen Street"]])
      expect(sameStopKey(a), a).toBe(sameStopKey(b))
    for (const [a, b] of [["Night market", "Market"], ["Tacos in Roma Norte", "Walk Roma Norte"], ["Kolsai Lake 1", "Hike to Kolsai Lake 2"], ["Museo del Jade", "Museo Frida Kahlo"], ["Central Park", "Central Park Zoo"], ["Hatteras Lighthouse", "Bodie Island Lighthouse"]])
      expect(sameStopKey(a), a).not.toBe(sameStopKey(b))
    const [stop, ...rest] = suggestStops(PLANS, [row(10, "Monte Albán ruins at opening", { score: 0 }), row(11, "Monte Albán ruins", { score: 0 }), row(10, "Itanoní", { score: 0.1 })], trip())
    expect(stop).toMatchObject({ title: "Monte Albán ruins at opening", plans: 2 })
    expect(rest).toHaveLength(1)
    expect(suggestStops(PLANS, [row(10, "Monte Albán ruins at opening")], trip({ days: days(["monte alban ruins"]) }))).toEqual([])
  })

  it("a street address in a name is never suggested", () => {
    expect(titles([row(10, "party at 1418 w magnolia ave"), row(10, "Itanoní")])).toEqual(["Itanoní"])
  })
})

describe("the order", () => {
  it("stops in more plans first, once per plan, then discover's order; ones already in the plan are dropped", () => {
    const rows = [row(10, "Mezcaloteca"), row(10, "mezcaloteca"), row(10, "Itanoní"), row(12, "Boulenc"), row(11, "Las Quince Letras"), row(12, "las quince letras")]
    const list = suggestStops(PLANS, rows, trip({ days: days(["dinner at boulenc"], []) }))
    expect(list.map((s) => [s.title, s.plans, s.from.name])).toEqual([["Las Quince Letras", 2, "maya"], ["Mezcaloteca", 1, "tinerary picks"], ["Itanoní", 1, "tinerary picks"]])
    expect(list[1].from.href).toBe("/p/plan-10-ab12")
  })

  it("a stop with a weekday in its name goes on that day and moves up; without that day it moves down, never away", () => {
    const rows = [row(10, "Mezcaloteca", { day_number: 1 }), row(10, "Tlacolula Sunday market", { day_number: 3 })]
    const [first] = suggestStops(PLANS, rows, trip())
    expect(first).toMatchObject({ title: "Tlacolula Sunday market", day: 2, because: "sunday" })
    expect(titles(rows, trip({ days: days([], []) }))).toEqual(["Mezcaloteca", "Tlacolula Sunday market"])
    expect(titles(rows, trip({ date: "" }))).toEqual(["Mezcaloteca", "Tlacolula Sunday market"])
    expect(weekdayInTitle("Chatuchak Weekend Market")).toBeNull()
  })

  it("the weekday in its own plan counts too, and is said only when every plan agrees", () => {
    const one = suggestStops(PLANS, [row(10, "Mezcaloteca", { day_number: 1, weekday: 6 })], trip())[0]
    expect(one).toMatchObject({ day: 1, because: null })
    const two = suggestStops(PLANS, [row(10, "Mezcaloteca", { weekday: 6 }), row(11, "Mezcaloteca", { weekday: 6 })], trip())[0]
    expect(two).toMatchObject({ day: 1, because: "saturday", plans: 2 })
  })

  it("with no matching day it keeps the day it had there, or goes to the emptiest", () => {
    const draft = trip({ date: "", days: days(["a"], ["b"], []) })
    expect(suggestStops(PLANS, [row(10, "Itanoní", { day_number: 2 })], draft)[0].day).toBe(1)
    expect(suggestStops(PLANS, [row(10, "Itanoní", { day_number: 9 })], draft)[0].day).toBe(2)
  })

  it("an event prefers stops near its time", () => {
    const rows = [row(10, "Panadería", { clock: "08:00" }), row(10, "Mezcaloteca", { clock: "20:00" }), row(10, "Itanoní")]
    const event = { kind: "plan" as const, date: "2027-03-05", days: days([{ name: "dinner", time: "19:00" }]) }
    expect(titles(rows, event)).toEqual(["Mezcaloteca", "Panadería", "Itanoní"])
  })
})

describe("adding one", () => {
  const stop = (over = {}) => ({ key: "k", title: "Itanoní", area: "Oaxaca", time: "", town: "", plans: 1, from: { id: id(10), name: "maya", href: "/p/x" }, day: 0, because: null, ...over })
  const names = (list: PlanDay[]) => list.map((d) => d.stops.map((s) => s.name))

  it("fills an empty slot, else goes in time order, else last", () => {
    expect(names(addSuggested(days(["a", ""], ["b"]), stop()))).toEqual([["a", "Itanoní"], ["b"]])
    expect(names(addSuggested(days([{ name: "a", time: "09:00" }, { name: "b", time: "20:00" }]), stop({ time: "13:00" })))).toEqual([["a", "Itanoní", "b"]])
    expect(names(addSuggested(days(["a"], ["b"]), stop({ day: 1 })))).toEqual([["a"], ["b", "Itanoní"]])
  })

  it("copies name, area and time, and carries where it came from through saving, sending and editing", () => {
    const list = addSuggested(days([]), stop({ time: "13:00" }))
    expect(list[0].stops[0]).toMatchObject({ name: "Itanoní", address: "Oaxaca", time: "13:00", note: "", from: id(10) })
    const draft = normalizeDraft(JSON.parse(JSON.stringify({ kind: "trip", title: "TEST", date: "2027-03-05", place: "Oaxaca", days: list, visibility: "private", cover: "", starter: null })))!
    expect(stopsToSend(draft)[0]).toMatchObject({ title: "Itanoní", location: "Oaxaca", time: "13:00", suggestedFrom: id(10) })
    expect(tripChanges(draft, [], { makePublic: false, tripTimeZone: "America/Chicago" }).insert[0]).toMatchObject({ title: "Itanoní", suggested_from: id(10) })
    const own = normalizeDraft({ ...draft, days: days(["mine"]) })!
    expect(tripChanges(own, [], { makePublic: false, tripTimeZone: null }).insert[0]).not.toHaveProperty("suggested_from")
  })

  it("names the maker the way the mockup does", () => {
    expect(fromText("tinerary picks")).toBe("tinerary picks")
    expect(fromText("maya")).toBe("maya’s plan")
  })
})
