import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => createElement("a", { href, ...rest }, children),
}))

import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import {
  cardDates,
  cardMeta,
  countsLine,
  coverLine,
  coverWord,
  emptyTitle,
  filterCards,
  moreStopsText,
  moveSelection,
  scrimContrast,
  SCRIM_BOTTOM,
  SCRIM_TOP,
  placeWord,
  toDiscoverCard,
  DISCOVER_FILTERS,
  type DiscoverCardData,
} from "@/lib/discover"

const root = join(__dirname, "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")
const NOW = new Date(2026, 4, 1)

const trip: DiscoverCardData = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "lisbon-with-the-girls",
  title: "Lisbon with the girls",
  kind: "trip",
  startDate: "2026-05-14",
  endDate: "2026-05-18",
  dateTbd: false,
  location: "Lisbon, Portugal",
  imageUrl: null,
  author: { id: "22222222-2222-4222-8222-222222222222", name: "Maya", avatarUrl: null },
  steals: 58,
  saves: 212,
  saved: false,
  stopCount: 9,
  firstStops: ["Pastéis de Belém", "Tram 28", "Sunset at Miradouro"],
}

const event: DiscoverCardData = {
  ...trip,
  id: "33333333-3333-4333-8333-333333333333",
  slug: null,
  title: "Pearl night out",
  kind: "event",
  startDate: "2026-02-21",
  endDate: "2026-02-21",
  location: "San Antonio, TX",
  steals: 0,
  saves: 0,
  stopCount: 3,
  firstStops: ["Tacos", "Drinks", "Dancing"],
}

const render = (card: DiscoverCardData, props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(DiscoverCard, { card, viewerId: null, ...props }))

describe("discover card words", () => {
  it("names the place from the first part of the location", () => {
    expect(placeWord("Lisbon, Portugal")).toBe("Lisbon")
    expect(placeWord("500 Main St, Marfa, TX")).toBe("Marfa")
    expect(placeWord(null)).toBe("")
  })

  it("writes dates short, with the year only when it is not this year", () => {
    expect(cardDates(trip, NOW)).toBe("may 14–18")
    expect(cardDates(event, NOW)).toBe("sat, feb 21")
    expect(cardDates({ startDate: "2026-05-30", endDate: "2026-06-02", dateTbd: false }, NOW)).toBe("may 30 – jun 2")
    expect(cardDates({ startDate: "2027-03-12", endDate: "2027-03-14", dateTbd: false }, NOW)).toBe("mar 12–14, 2027")
    expect(cardDates({ startDate: "2026-12-30", endDate: "2027-01-02", dateTbd: false }, NOW)).toBe("dec 30, 2026 – jan 2, 2027")
  })

  it("says so when there is no date, and never shows a reversed range", () => {
    expect(cardDates({ startDate: null, endDate: null, dateTbd: false }, NOW)).toBe("no date yet")
    expect(cardDates({ startDate: "2026-05-14", endDate: "2026-05-18", dateTbd: true }, NOW)).toBe("no date yet")
    expect(cardDates({ startDate: "2026-02-07", endDate: "2026-01-29", dateTbd: false }, NOW)).toBe("sat, feb 7")
  })

  it("puts place and dates on one line", () => {
    expect(cardMeta(trip, NOW)).toBe("Lisbon · may 14–18")
    expect(cardMeta({ ...trip, location: null }, NOW)).toBe("may 14–18")
  })

  it("picks the big cover word: the place for a trip, the day for an event", () => {
    expect(coverWord(trip)).toBe("Lisbon")
    expect(coverWord(event)).toBe("saturday")
    expect(coverWord({ ...trip, location: null })).toBe("thursday")
    expect(coverWord({ ...event, startDate: null })).toBe("San Antonio")
    expect(coverWord({ ...event, startDate: null, location: null })).toBe("event")
  })

  it("sums up length on the cover", () => {
    expect(coverLine(trip)).toBe("5 days · 9 stops")
    expect(coverLine(event)).toBe("3 stops")
  })

  it("reads counts as the trip's numbers, steals first", () => {
    expect(countsLine(58, 212)).toBe("58 steals · 212 saves")
    expect(countsLine(1, 1)).toBe("1 steal · 1 save")
    expect(countsLine(0, 3)).toBe("0 steals · 3 saves")
    expect(countsLine(0, 0)).toBe("")
  })

  it("counts the stops that are not shown", () => {
    expect(moreStopsText(9, 3)).toBe("+6 more stops")
    expect(moreStopsText(4, 3)).toBe("+1 more stop")
    expect(moreStopsText(3, 3)).toBe("")
  })
})

describe("discover feed rules", () => {
  it("filters by all, trips, events and never says itinerary or plans", () => {
    expect(DISCOVER_FILTERS.map((f) => f.label)).toEqual(["all", "trips", "events"])
    expect(filterCards([trip, event], "all")).toHaveLength(2)
    expect(filterCards([trip, event], "trip")).toEqual([trip])
    expect(filterCards([trip, event], "event")).toEqual([event])
  })

  it("names the empty state by filter", () => {
    expect(emptyTitle("all")).toBe("nothing to steal yet")
    expect(emptyTitle("trip")).toBe("no trips yet")
    expect(emptyTitle("event")).toBe("no events yet")
  })

  it("moves the selection with the arrow keys and stops at the ends", () => {
    expect(moveSelection(-1, 1, 5)).toBe(0)
    expect(moveSelection(-1, -1, 5)).toBe(0)
    expect(moveSelection(0, 1, 5)).toBe(1)
    expect(moveSelection(4, 1, 5)).toBe(4)
    expect(moveSelection(0, -1, 5)).toBe(0)
    expect(moveSelection(0, 1, 0)).toBe(-1)
  })

  it("turns a database row into a card, hiding an exact address when asked", () => {
    const card = toDiscoverCard({
      id: "x",
      slug: "s",
      title: "  Night out ",
      kind: "event",
      start_date: "2026-02-21",
      end_date: null,
      date_tbd: false,
      location: "123 Pearl Pkwy, San Antonio, TX",
      share_precise_location: false,
      image_url: null,
      author_id: "a",
      author_name: "",
      author_username: "maya",
      author_avatar_url: null,
      steals: 2,
      saves: "4",
      saved: true,
      stop_count: 5,
      first_stops: ["One", " ", "Two", "Three", "Four"],
    })
    expect(card.title).toBe("Night out")
    expect(card.location).toBe("San Antonio, TX")
    expect(card.author.name).toBe("maya")
    expect(card.saves).toBe(4)
    expect(card.saved).toBe(true)
    expect(card.firstStops).toEqual(["One", "Two", "Three"])
  })
})

describe("discover card", () => {
  const html = render(trip)

  it("leads with who made it, then the type", () => {
    expect(html.indexOf("Maya")).toBeGreaterThan(-1)
    expect(html.indexOf("Maya")).toBeLessThan(html.indexOf("Lisbon with the girls"))
    expect(html).toContain("made by")
    expect(html).toContain('href="/user/22222222-2222-4222-8222-222222222222"')
    expect(html).toMatch(/<\/svg>trip<\/span>/)
  })

  it("shows the gradient cover with the big place word when there is no photo", () => {
    expect(html).toContain("5 days · 9 stops")
    expect(html).toMatch(/>Lisbon<\/span>/)
    expect(render({ ...trip, imageUrl: "https://example.com/a.jpg" })).toContain('src="https://example.com/a.jpg"')
  })

  it("keeps the title to two lines and offers the full text", () => {
    expect(html).toMatch(/<h2[^>]*title="Lisbon with the girls"[^>]*line-clamp-2/)
    expect(render(trip, { headingLevel: "h3" })).toContain("<h3")
  })

  it("shows the counts with the title, not on the author row", () => {
    const counts = html.indexOf("58 steals · 212 saves")
    expect(counts).toBeGreaterThan(html.indexOf("</h2>"))
    expect(counts).toBeLessThan(html.indexOf("first stops"))
    expect(render(event)).not.toContain("0 steals")
  })

  it("lists the first three stops as a numbered route with the rest counted", () => {
    expect(html).toContain('aria-label="first stops"')
    expect(html).toContain("Pastéis de Belém")
    expect(html).toContain("Sunset at Miradouro")
    expect(html).toContain("+6 more stops")
    expect(render(event)).not.toContain("more stop")
  })

  it("has steal, then open, save and share, each with words", () => {
    expect(html).toContain('href="/steal/11111111-1111-4111-8111-111111111111"')
    expect(html).toContain("steal this trip")
    expect(render(event)).toContain("steal this event")
    expect(html).toContain('href="/p/lisbon-with-the-girls"')
    expect(render(event)).toContain('href="/event/33333333-3333-4333-8333-333333333333"')
    expect(html).toMatch(/aria-pressed="false"[^>]*>.*?save<\/button>/)
    expect(render({ ...trip, saved: true })).toMatch(/aria-pressed="true"[^>]*>.*?saved<\/button>/)
    // Without a native share sheet the button copies, so it says "copy link".
    expect(html).toContain("copy link")
    const order = ["steal this trip", ">open", ">save<", "copy link"].map((text) => html.indexOf(text))
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it("has no tap target under 44px and says nothing of itineraries", () => {
    expect(html).not.toMatch(/itinerar/i)
    expect(html.match(/h-11|h-12/g)?.length).toBeGreaterThanOrEqual(4)
  })

  it("draws a skeleton of the same card", () => {
    expect(renderToStaticMarkup(createElement(DiscoverCardSkeleton))).toContain('aria-hidden="true"')
  })
})

describe("one discover feed", () => {
  it("is the only feed: /discover uses it, and the home draws the same card", () => {
    expect(read("components/discover/discover-page.tsx")).toContain("<DiscoverFeed")
    expect(read("components/home/home-feed.tsx")).toContain("<DiscoverCard")
    expect(existsSync(join(root, "components/discovery-feed.tsx"))).toBe(false)
  })

  it("no longer has the guest version of the page", () => {
    const page = read("components/discover/discover-page.tsx")
    expect(page).not.toContain("guest")
    expect(read("app/browse/page.tsx")).toContain('redirect("/discover")')
  })

  it("uses the same card for following, saved and liked", () => {
    expect(read("components/home/home-feed.tsx")).toContain("fetchFollowingCards")
    expect(read("app/saved/page.tsx")).toContain('<KeptPage type="save"')
    expect(read("app/liked/page.tsx")).toContain('<KeptPage type="like"')
    expect(read("components/discover/card-list.tsx")).toContain("<DiscoverCard")
  })

  it("has the swipe hint, the keyboard hint and both states", () => {
    const feed = read("components/discover/discover-feed.tsx")
    expect(feed).toContain("swipe up for the next one")
    expect(feed).toContain("arrow keys.")
    // Which hint shows follows how the person points, never the screen's width.
    expect(feed).toContain('"[@media(hover:hover)_and_(pointer:fine)]:hidden"')
    expect(feed).not.toMatch(/md:(hidden|block|inline)/)
    expect(feed).toContain("scroll or press ↓ for the next one")
    expect(feed).toContain("snap-y snap-mandatory")
    expect(feed).toContain("max-w-[480px]")
    expect(feed).not.toContain("md:grid")
    expect(feed).toContain("loading trips and events…")
    expect(feed).toContain("start something")
    expect(feed).toContain("check again")
  })

  it("only shows trips marked show on discover", () => {
    const sql = read("supabase/migrations/096_discover_cards.sql")
    expect(sql).toContain("show_on_discover boolean not null default true")
    expect(sql).toMatch(/i\.is_public\s+and i\.show_on_discover/)
  })
})

describe("words over a cover photo", () => {
  it("keeps white text at WCAG AA on both scrim bands, even over a white photo", () => {
    expect(scrimContrast(SCRIM_TOP)).toBeGreaterThanOrEqual(4.5)
    expect(scrimContrast(SCRIM_BOTTOM)).toBeGreaterThanOrEqual(4.5)
    // No scrim at all would fail, so the check means something.
    expect(scrimContrast(0)).toBeLessThan(1.1)
    expect(scrimContrast(0.5)).toBeLessThan(4.5)
  })
})
