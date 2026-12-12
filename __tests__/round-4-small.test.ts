/**
 * Story 95: small things from round 4.
 *
 * - "email it" is a short note: a greeting, the dates, the place and
 *   "tap the link and say if you’re in. no sign-up.", then the link.
 * - The owner never sees "steal this" on their own plan: not on the trip
 *   page while it is still finding out who is looking, and not on their own
 *   card on discover (plans or photos).
 * - People on the plan pass on its share link (see e2e/round-4-small.spec.ts).
 * - Captions: the viewer shows the whole caption and the uploader and the
 *   owner can edit it (story 64, e2e/trip-photos.spec.ts and below).
 */
import fs from "fs"
import path from "path"
import { createElement as el } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) => el("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/growth", () => ({ logGrowthEvent: vi.fn(), countShare: vi.fn() }))
vi.mock("@/components/app-header", () => ({ AppHeader: () => null }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }))

import { TripPageView, type TripPageTrip } from "@/components/trip-page/trip-page-view"
import { AddPeopleBody, EMAIL_IT_LINE, emailDates, emailItHref } from "@/components/add-people-sheet"
import { LinkReady } from "@/components/start/link-ready"
import { DiscoverCard } from "@/components/discover/discover-card"
import { MediaCard } from "@/components/discover/media-card"
import type { DiscoverCardData } from "@/lib/discover"
import type { TripRsvp } from "@/components/trip-page/use-trip-rsvp"
import { shareCard, draftFromStarter } from "@/lib/start-flow"

const root = path.resolve(__dirname, "..")
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8")
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ")
const bodyOf = (href: string) => new URLSearchParams(href.slice("mailto:?".length).replace(/\+/g, "%2B")).get("body") ?? ""
const hrefOf = (html: string) => {
  const m = /<a href="(mailto:[^"]+)"/.exec(html)
  return m ? m[1].replace(/&amp;/g, "&") : ""
}

const URL_ = "https://tinerary.com/p/0123456789abcdef0123456789abcdef"

describe("email it", () => {
  it("has a greeting, the title, the dates, the place, one line and the link", () => {
    const href = emailItHref("NYC & friends", URL_, { dates: "mar 5 – mar 7", place: "New York, NY" })
    const q = new URLSearchParams(href.slice("mailto:?".length).replace(/\+/g, "%2B"))
    expect(q.get("subject")).toBe("NYC & friends")
    expect(bodyOf(href).split("\n")).toEqual(["hi!", "", "NYC & friends", "mar 5 – mar 7", "New York, NY", "", EMAIL_IT_LINE, URL_])
    expect(EMAIL_IT_LINE).toBe("tap the link and say if you’re in. no sign-up.")
  })

  it("leaves out dates and place when there are none", () => {
    expect(bodyOf(emailItHref("game night", URL_)).split("\n")).toEqual(["hi!", "", "game night", "", EMAIL_IT_LINE, URL_])
    expect(emailDates({ start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: true })).toBe("")
    expect(emailDates({ start_date: null })).toBe("")
  })

  it("the add people sheet fills it in from the plan", () => {
    const html = renderToStaticMarkup(el(AddPeopleBody, { title: "NYC & friends", url: URL_, canShare: false, dates: "mar 5 – mar 7", place: "  Brooklyn  " }))
    const body = bodyOf(hrefOf(html))
    expect(body).toContain("hi!")
    expect(body).toContain("mar 5 – mar 7")
    expect(body).toContain("Brooklyn")
    expect(body).toContain(EMAIL_IT_LINE)
  })

  it("the trip page hands the sheet the plan's dates and place", () => {
    const src = read("components/add-people-sheet.tsx")
    expect(src).toMatch(/dates=\{emailDates\(trip\)\}/)
    expect(src).toMatch(/place=\{trip\.location\}/)
  })

  it("the screen after creating fills it in too, without 'no date yet'", () => {
    const draft = { ...draftFromStarter("trip", null), title: "3 days in nyc", place: "New York" }
    const card = shareCard(draft)
    expect(card.place).toBe("New York")
    const html = renderToStaticMarkup(el(LinkReady, { state: "ready", card, url: URL_, id: "abc" }))
    const body = bodyOf(hrefOf(html))
    expect(body).toContain("hi!")
    expect(body).toContain("New York")
    expect(body).toContain(EMAIL_IT_LINE)
    expect(body).not.toContain("no date yet")
  })
})

const TRIP: TripPageTrip = {
  id: "trip-1",
  slug: "nyc-weekend",
  title: "NYC & friends",
  isTrip: true,
  location: "new york",
  start_date: "2027-03-05",
  end_date: "2027-03-07",
  user_id: "owner-id",
  host_name: "Maya",
  days: [{ day: 1, date: "2027-03-05", activities: [{ id: "s1", title: "check in" }] }],
}
const RSVP = { rows: [], done: false, choice: null, name: "", asksName: false } as unknown as TripRsvp

describe("the owner never sees steal on their own plan", () => {
  it("not while the page is still finding out who is looking", () => {
    const html = renderToStaticMarkup(
      el(TripPageView, { trip: TRIP, kind: "visitor", isOwner: false, signedIn: false, credit: null, rsvp: RSVP, pending: true }),
    )
    expect(text(html)).not.toMatch(/steal this/)
  })

  it("a visitor, once known, still gets steal", () => {
    const html = renderToStaticMarkup(el(TripPageView, { trip: TRIP, kind: "visitor", isOwner: false, signedIn: false, credit: null, rsvp: RSVP }))
    expect(text(html)).toMatch(/steal this trip/)
  })

  const card: DiscoverCardData = {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "lisbon",
    title: "Lisbon with the girls",
    kind: "trip",
    startDate: null,
    endDate: null,
    dateTbd: true,
    location: "Lisbon, Portugal",
    imageUrl: null,
    author: { id: "22222222-2222-4222-8222-222222222222", name: "Maya", avatarUrl: null },
    steals: 1,
    saves: 1,
    saved: false,
    stopCount: 1,
    firstStops: ["Tram 28"],
    coverMedia: [{ url: "https://example.com/a.jpg", kind: "photo" }],
  }

  it("on their own discover card", () => {
    const mine = text(renderToStaticMarkup(el(DiscoverCard, { card, viewerId: card.author.id })))
    expect(mine).not.toMatch(/steal this/)
    expect(mine).toMatch(/\bedit\b/)
    const theirs = text(renderToStaticMarkup(el(DiscoverCard, { card, viewerId: "someone-else" })))
    expect(theirs).toMatch(/steal this trip/)
  })

  it("on their own card in photos view", () => {
    const mine = text(renderToStaticMarkup(el(MediaCard, { card, viewerId: card.author.id, near: true })))
    expect(mine).not.toMatch(/steal this/)
    const theirs = text(renderToStaticMarkup(el(MediaCard, { card, viewerId: "someone-else", near: true })))
    expect(theirs).toMatch(/steal this trip/)
  })
})

describe("people on the plan pass on its share link", () => {
  it("copy link uses the share link this device opened the plan with", () => {
    const src = read("components/trip-page/trip-page-view.tsx")
    expect(src).toMatch(/sharePass\(trip\.id\)/)
  })
})
