import fs from "fs"
import path from "path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  answerFromParam,
  answeredText,
  arrivedInApp,
  dayLabel,
  firstName,
  lengthLine,
  possessive,
  summaryLine,
  tripDayCount,
  tripPageDates,
  visitorKind,
  whosInGroups,
  countsLine,
  namesWithheld,
  NAME_PROMISE,
  NAMES_HIDDEN,
  type VisitorKind,
  type WhosInRow,
} from "@/lib/trip-page"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/growth", () => ({ logGrowthEvent: vi.fn(), countShare: vi.fn() }))
vi.mock("@/components/app-header", () => ({ AppHeader: () => null }))

import { TripPageSkeleton, TripPageView, type TripPageTrip } from "@/components/trip-page/trip-page-view"
import type { TripRsvp } from "@/components/trip-page/use-trip-rsvp"

const root = path.resolve(__dirname, "..")
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")

describe("who is looking", () => {
  const base = { isOwner: false, isPublic: true, hasInviteParam: false, isInvitee: false, arrivedInApp: false }

  it("the owner gets the owner's bar", () => {
    expect(visitorKind({ ...base, isOwner: true, hasInviteParam: true })).toBe("owner")
  })
  it("a link that is not public, or carries the invite, is an invitation", () => {
    expect(visitorKind({ ...base, isPublic: false, arrivedInApp: true })).toBe("invited")
    expect(visitorKind({ ...base, hasInviteParam: true, arrivedInApp: true })).toBe("invited")
    expect(visitorKind({ ...base, isInvitee: true, arrivedInApp: true })).toBe("invited")
  })
  it("a public trip opened from discover or a profile is a visit", () => {
    expect(visitorKind({ ...base, arrivedInApp: true })).toBe("visitor")
  })
  it("a public trip opened from its own link is an invitation", () => {
    expect(visitorKind(base)).toBe("invited")
  })

  const trip = { currentPath: "/p/3-days-in-nyc", tripId: "a42dc7fe-4e09-4ee4-8310-834982d09e8d" }
  it("opening the link itself is not browsing, whichever address it was", () => {
    expect(arrivedInApp({ ...trip, loadedPath: "/p/3-days-in-nyc", sameSiteReferrerPath: null })).toBe(false)
    expect(arrivedInApp({ ...trip, loadedPath: `/event/${trip.tripId}`, sameSiteReferrerPath: null })).toBe(false)
  })
  it("getting there from another page of the site is browsing", () => {
    expect(arrivedInApp({ ...trip, loadedPath: "/browse", sameSiteReferrerPath: null })).toBe(true)
    expect(arrivedInApp({ ...trip, loadedPath: "/p/3-days-in-nyc", sameSiteReferrerPath: "/user/abc" })).toBe(true)
  })
  it("coming back from signing in or stealing is not browsing", () => {
    expect(arrivedInApp({ ...trip, loadedPath: "/auth", sameSiteReferrerPath: null })).toBe(false)
    expect(arrivedInApp({ ...trip, loadedPath: "/p/3-days-in-nyc", sameSiteReferrerPath: "/auth" })).toBe(false)
    expect(arrivedInApp({ ...trip, loadedPath: "/steal/other", sameSiteReferrerPath: null })).toBe(false)
  })
})

describe("the header's words", () => {
  it("length and stop count", () => {
    expect(lengthLine({ isTrip: true, days: 3, stops: 9 })).toBe("3 days · 9 stops")
    expect(lengthLine({ isTrip: true, days: 1, stops: 1 })).toBe("1 day · 1 stop")
    expect(lengthLine({ isTrip: true, days: 3, stops: 0 })).toBe("3 days · no stops yet")
    expect(lengthLine({ isTrip: false, days: 1, stops: 3 })).toBe("3 stops")
    expect(lengthLine({ isTrip: true, days: null, stops: 2 })).toBe("2 stops")
  })
  it("dates read like the design, with a year only when it is not this year", () => {
    const now = new Date(2027, 0, 5)
    expect(tripPageDates("2027-03-12", "2027-03-14", now)).toBe("fri mar 12 – sun mar 14")
    expect(tripPageDates("2027-03-12", "2027-03-12", now)).toBe("fri mar 12")
    expect(tripPageDates("2027-03-12", null, now)).toBe("fri mar 12")
    expect(tripPageDates("2028-03-12", "2028-03-14", now)).toBe("sun mar 12 – tue mar 14, 2028")
    expect(tripPageDates(null, null, now)).toBe("")
    expect(dayLabel("Fri Mar 12 2027")).toBe("fri mar 12")
    expect(tripDayCount("2027-03-12", "2027-03-14")).toBe(3)
    expect(tripDayCount("2027-03-12", null)).toBe(1)
    expect(tripDayCount(null, null)).toBeNull()
  })
  it("the one-line summary names the first stops and counts the rest", () => {
    expect(summaryLine(["dinner", "drinks", "after"], "maya")).toBe("dinner, drinks, after")
    expect(summaryLine(["a", "b", "c", "d", "e", "f"], "maya")).toBe("a, b, c, d and 2 more")
    expect(summaryLine([], "maya")).toBe("maya hasn’t added stops yet.")
  })
  it("names", () => {
    expect(firstName("Winston Bishopp")).toBe("Winston")
    expect(firstName("someone@example.com")).toBe("someone")
    expect(firstName(null)).toBe("")
    expect(possessive("maya")).toBe("maya’s")
    expect(possessive("jess")).toBe("jess’")
  })
})

describe("who's in", () => {
  const rows: WhosInRow[] = [
    { first_name: "jo", response: "going" },
    { first_name: "riley", response: "going", is_you: true },
    { first_name: "sam", response: "going" },
    { first_name: "dev", response: "maybe" },
  ]
  it("counts and first names for in, maybe and can't, with you marked", () => {
    const [going, maybe, no] = whosInGroups(rows)
    expect(going).toMatchObject({ label: "in", count: 3, names: "jo, sam, riley (you)", yours: true })
    expect(maybe).toMatchObject({ label: "maybe", count: 1, names: "dev", yours: false })
    expect(no).toMatchObject({ label: "can’t", count: 0, names: "no one yet" })
  })
  it("someone the names are kept from gets one line of counts", () => {
    // What the database gives a visitor who has not answered: an empty name in every row.
    const hidden: WhosInRow[] = [
      { first_name: "", response: "going" },
      { first_name: "", response: "going" },
      { first_name: "", response: "maybe" },
    ]
    expect(namesWithheld(hidden)).toBe(true)
    expect(countsLine(hidden)).toBe("2 in · 1 maybe · 0 can’t")
    // Someone who answered can't keeps their own name and still gets counts only.
    const cant: WhosInRow[] = [...hidden, { first_name: "riley", response: "no", is_you: true }]
    expect(namesWithheld(cant)).toBe(true)
    expect(countsLine(cant)).toBe("2 in · 1 maybe · 1 can’t")
    // Someone who is in was sent the names.
    expect(namesWithheld(rows)).toBe(false)
    expect(namesWithheld([{ first_name: "riley", response: "going", is_you: true }])).toBe(false)
    expect(NAMES_HIDDEN).toBe("names show once you’re in or a maybe.")
    expect(NAME_PROMISE).toBe("only people on this plan see your name.")
  })
  it("what the bar says after answering", () => {
    expect(answeredText("going", "riley")).toBe("you’re in, riley")
    expect(answeredText("maybe", "riley")).toBe("you’re a maybe, riley")
    expect(answeredText("no", "")).toBe("you can’t make it, you")
  })
  it("reads an answer from an email link", () => {
    expect(answerFromParam("accept")).toBe("going")
    expect(answerFromParam("tentative")).toBe("maybe")
    expect(answerFromParam("decline")).toBe("no")
    expect(answerFromParam("true")).toBeNull()
  })
})

const TRIP: TripPageTrip = {
  id: "a42dc7fe-4e09-4ee4-8310-834982d09e8d",
  slug: "3-days-in-nyc",
  title: "3 days in nyc",
  isTrip: true,
  location: "new york city",
  start_date: "2027-03-12",
  end_date: "2027-03-14",
  date_tbd: false,
  user_id: "owner-id",
  host_name: "Maya Lopez",
  days: [
    { day: 1, date: "Fri Mar 12 2027", activities: [{ id: "1", title: "drop bags", time: "3:00 PM" }, { id: "2", title: "pizza", description: "cash only." }] },
    { day: 2, date: "Sat Mar 13 2027", activities: [{ id: "3", title: "the met" }] },
  ],
}

const rsvp = (over: Partial<TripRsvp> = {}): TripRsvp => ({
  rows: [],
  choice: null,
  done: false,
  name: "",
  asksName: false,
  sending: false,
  error: "",
  pick: () => {},
  setName: () => {},
  send: () => {},
  change: () => {},
  reload: () => {},
  ...over,
})

const el = createElement as (type: unknown, props: Record<string, unknown>) => React.ReactElement
const render = (kind: VisitorKind, over: Partial<TripRsvp> = {}, trip: TripPageTrip = TRIP, credit: { name: string; href: string } | null = null) =>
  renderToStaticMarkup(el(TripPageView, { trip, kind, isOwner: kind === "owner", signedIn: false, credit, rsvp: rsvp(over) }))
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ")

describe("the trip page", () => {
  it("header: type, length and stops, title, place, dates, summary, made by, stolen from", () => {
    const html = render("invited", {}, TRIP, { name: "dre", href: "/event/source" })
    const t = text(html)
    expect(t).toContain("trip")
    expect(t).toContain("3 days · 3 stops")
    expect(html).toMatch(/<h1[^>]*>3 days in nyc<\/h1>/)
    expect(t).toContain("new york city")
    expect(t).toContain("fri mar 12 – sun mar 14")
    expect(t).toContain("drop bags, pizza, the met")
    expect(html).toMatch(/href="\/user\/owner-id"[^>]*>[\s\S]*made by[\s\S]*Maya Lopez/)
    expect(html).toMatch(/href="\/event\/source"[^>]*>[\s\S]*stolen from[\s\S]*dre/)
  })

  it("is never called an itinerary, and credits with 'made by'", () => {
    const t = text(render("invited")) + text(render("owner")) + text(render("visitor"))
    expect(t).not.toMatch(/itinerar(y|ies)/i)
    expect(t).not.toMatch(/planned by|created by/i)
  })

  it("a trip's stops sit in day cards, numbered straight through, with time and note", () => {
    const html = render("invited")
    const t = text(html)
    expect(t).toMatch(/day 1\s+fri mar 12/)
    expect(t).toMatch(/day 2\s+sat mar 13/)
    expect(t).toMatch(/stop 1 drop bags 3:00 PM/)
    expect(t).toMatch(/stop 2 pizza cash only\./)
    expect(t).toMatch(/stop 3 the met/)
  })

  it("an event is one list with no day headings", () => {
    const event: TripPageTrip = { ...TRIP, isTrip: false, start_date: null, end_date: null, date_tbd: true, days: [{ day: 1, date: null, activities: TRIP.days[0].activities }] }
    const t = text(render("invited", {}, event))
    expect(t).not.toMatch(/day 1/)
    expect(t).toContain("event")
    expect(t).toContain("steal this event")
    expect(t).toContain("no date yet")
    expect(t).toContain("Maya’s still picking")
  })

  it("invited: asked 'are you in?' with three answers and no sign-up", () => {
    const t = text(render("invited"))
    expect(t).toContain("are you in?")
    expect(t).toContain("no sign-up. just a first name.")
    for (const label of ["i’m in", "maybe", "can’t"]) expect(t).toContain(label)
    expect(t).toContain("want your own version?")
    expect(t).not.toContain("you made this")
  })

  it("invited: a guest who tapped an answer is asked for a first name only", () => {
    const html = render("invited", { choice: "going", asksName: true })
    expect(html).toContain('autoComplete="given-name"')
    expect(text(html)).toContain("your first name")
    expect(html).not.toMatch(/type="(email|password)"/)
  })

  it("invited, answered: 'you're in, [name]', change, and steal this trip", () => {
    const t = text(render("invited", { choice: "going", done: true, name: "riley", rows: [{ first_name: "riley", response: "going", is_you: true }] }))
    expect(t).toContain("you’re in, riley")
    expect(t).toContain("change")
    expect(t).toContain("steal this trip")
    expect(t).toContain("riley (you)")
    expect(t).not.toContain("are you in?")
  })

  it("visitor: no RSVP, just steal this trip and copy link", () => {
    const html = render("visitor")
    const t = text(html)
    expect(t).not.toContain("are you in?")
    expect(t).toContain("steal this trip")
    expect(t).toContain("copy link")
    expect(html).toContain(`href="/steal/${TRIP.id}"`)
  })

  it("owner: told what friends see, with edit trip, copy link and print cards", () => {
    const html = render("owner")
    const t = text(html)
    expect(t).toContain("you made this. this is what your friends see.")
    expect(html).toContain(`href="/start/plan?edit=${TRIP.id}"`)
    expect(t).toContain("edit trip")
    expect(t).toContain("copy link")
    expect(html).toContain(`href="/itinerary/${TRIP.id}/print"`)
    expect(t).toContain("print cards")
    expect(t).not.toContain("are you in?")
    expect(t).not.toContain("steal this")
  })

  it("states: no stops yet, no answers yet, loading", () => {
    const empty = text(render("invited", {}, { ...TRIP, days: [] }))
    expect(empty).toContain("3 days · no stops yet")
    expect(empty).toContain("no stops yet")
    expect(empty).toContain("Maya hasn’t added stops yet.")
    expect(empty).not.toContain("want your own version?")
    expect(text(render("invited"))).toContain("no answers yet")
    expect(text(render("invited", { rows: null }))).toContain("loading answers")
    expect(text(renderToStaticMarkup(el(TripPageSkeleton, {})))).toContain("loading the plan…")
  })

  it("leaves photos, packing, expenses and comments off the page", () => {
    const source = read("components/trip-page/trip-page-view.tsx") + read("components/trip-page-client.tsx").split("export function TripPageClient")[1]
    expect(source).not.toMatch(/Photo|Packing|Expense|Comment/)
  })

  it("who's in gives first names only to people on the plan", () => {
    const sql = read("supabase/migrations/108_names_on_the_plan.sql")
    expect(sql).toContain("returns table(first_name text, response text, is_you boolean)")
    expect(sql).toMatch(/case when coalesce\(v\.on_plan, false\) or e\.is_you then e\.first_name else '' end/)
    expect(sql).not.toMatch(/\bemail\b(?! address)/)
    // The promise is on the page, under the box, and the old line is still above it.
    const page = read("components/trip-page/trip-page-view.tsx")
    expect(page).toContain("{NAME_PROMISE}")
    expect(page).not.toContain("no sign-up needed.")
    expect(page.match(/hint="no sign-up\. just a first name\."/g)).toHaveLength(2)
  })

  it("who's in only ever hands out first names", () => {
    const sql = read("supabase/migrations/095_trip_whos_in.sql")
    expect(sql).toContain("returns table(first_name text, response text, is_you boolean)")
    expect(sql).not.toMatch(/\bemail\b(?! address)/)
  })
})
