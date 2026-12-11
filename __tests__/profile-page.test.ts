import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { join } from "node:path"

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => createElement("a", { href, ...rest }, children),
}))

import { DiscoverCard } from "@/components/discover/discover-card"
import { followSigninHref, followSignupHref, pickAuteurSeason } from "@/lib/author-profile"
import type { DiscoverCardData } from "@/lib/discover"
import {
  auteurSeason,
  countText,
  emptyOtherText,
  emptyOwnerCta,
  emptyOwnerTitle,
  firstNameLower,
  handleText,
  initials,
  mostStolenId,
  profileStats,
  profileViewer,
  seeAllText,
  tabCards,
} from "@/lib/profile-page"
import type { Season } from "@/lib/seasons"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

const card = (id: string, kind: "trip" | "event", steals: number): DiscoverCardData => ({
  id,
  slug: id,
  title: `title ${id}`,
  kind,
  startDate: "2027-03-12",
  endDate: kind === "trip" ? "2027-03-14" : "2027-03-12",
  dateTbd: false,
  location: "Austin, TX",
  imageUrl: null,
  author: { id: "owner", name: "Noor Haddad", avatarUrl: null },
  steals,
  saves: 0,
  saved: false,
  stopCount: 4,
  firstStops: ["one", "two", "three"],
})

const cards = [card("a", "trip", 41), card("b", "event", 9), card("c", "trip", 126), card("d", "trip", 0), card("e", "trip", 0)]

describe("profile words", () => {
  it("knows who is looking", () => {
    expect(profileViewer(null, "p")).toBe("guest")
    expect(profileViewer("x", "p")).toBe("member")
    expect(profileViewer("p", "p")).toBe("owner")
  })

  it("writes initials, first name and handle as typed", () => {
    expect(initials("Noor Haddad")).toBe("NH")
    expect(initials("Awa de la Ndiaye")).toBe("AN")
    expect(initials("Sam")).toBe("S")
    expect(initials("  ")).toBe("?")
    expect(firstNameLower("Noor Haddad")).toBe("Noor")
    expect(handleText("NoorGoes")).toBe("@NoorGoes")
    expect(handleText("@awa")).toBe("@awa")
    expect(handleText(null)).toBe("")
  })

  it("groups big counts", () => {
    expect(countText(348)).toBe("348")
    expect(countText(2140)).toBe("2,140")
    expect(countText(1234567)).toBe("1,234,567")
  })

  it("counts what was made and how often it was stolen", () => {
    expect(profileStats(cards)).toEqual({ made: 5, stolen: 176 })
    expect(profileStats([])).toEqual({ made: 0, stolen: 0 })
  })

  it("splits trips from events, most stolen first, then as given", () => {
    expect(tabCards(cards, "trip").map((c) => c.id)).toEqual(["c", "a", "d", "e"])
    expect(tabCards(cards, "event").map((c) => c.id)).toEqual(["b"])
  })

  it("marks the top trip most stolen only once something was stolen", () => {
    expect(mostStolenId(tabCards(cards, "trip"))).toBe("c")
    expect(mostStolenId([card("x", "trip", 0)])).toBeNull()
    expect(mostStolenId([])).toBeNull()
  })

  it("words see-all and the empty states with trip and event", () => {
    expect(seeAllText(12, "trip")).toBe("see all 12 trips")
    expect(seeAllText(5, "event")).toBe("see all 5 events")
    expect(emptyOwnerTitle("trip")).toBe("your first trip goes here")
    expect(emptyOwnerTitle("event")).toBe("your first event goes here")
    expect(emptyOwnerCta("trip")).toBe("start a trip")
    expect(emptyOwnerCta("event")).toBe("start an event")
    expect(emptyOtherText("trip", "noor")).toBe("no trips from noor yet. follow to see the first one.")
  })
})

describe("auteur season", () => {
  const season = (number: number, status: Season["status"], release_date: string | null = null): Season => ({
    id: `s${number}`,
    number,
    title: `Season ${number}`,
    release_month: "2026-09-01",
    release_date,
    status,
  })

  it("takes the number and the date from the season row", () => {
    expect(auteurSeason(season(2, "released"))).toEqual({
      short: "season 02",
      line: "picked by tinerary for season 02 · september 2026",
    })
    expect(auteurSeason(season(11, "released", "2026-09-14")).line).toBe("picked by tinerary for season 11 · september 14, 2026")
  })

  it("has no hardcoded season in the page or its helpers", () => {
    for (const file of ["components/public-profile.tsx", "lib/profile-page.ts", "lib/author-profile.ts"]) {
      expect(read(file)).not.toMatch(/season 0\d|fall 20\d\d/i)
    }
    expect(read("lib/author-profile.ts")).toContain('.from("auteurs")')
    expect(read("lib/author-profile.ts")).toContain("seasons:season_id(")
  })

  it("names the newest released season and ignores one that is not out", () => {
    const rows = [{ seasons: season(1, "released") }, { seasons: [season(2, "released")] }, { seasons: season(3, "upcoming") }]
    expect(pickAuteurSeason(rows, "2026-12-10")?.number).toBe(2)
    expect(pickAuteurSeason([{ seasons: season(3, "upcoming") }], "2026-12-10")).toBeNull()
    expect(pickAuteurSeason([{ seasons: null }])).toBeNull()
  })
})

describe("profile trip cards", () => {
  const html = (props: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(DiscoverCard, { card: cards[2], viewerId: null, hideAuthor: true, ...props }))

  it("is the discover card without the author row", () => {
    const out = html({})
    expect(out).not.toContain("made by")
    expect(out).not.toContain("Noor Haddad")
    expect(out).toContain("steal this trip")
    expect(out).toContain('aria-label="first stops"')
  })

  it("marks the most stolen one", () => {
    expect(html({ badge: "most stolen" })).toContain("most stolen")
    expect(html({})).not.toContain("most stolen")
  })

  it("gives the owner edit instead of steal", () => {
    const out = html({ ownerEdit: true })
    expect(out).toContain('href="/start/plan?edit=c"')
    expect(out).toMatch(/<\/svg>edit<\/a>/)
    expect(out).not.toContain("steal this")
  })
})

describe("profile page", () => {
  const page = read("components/public-profile.tsx")

  it("is one page for guests, members and the owner", () => {
    const route = read("app/user/[id]/page.tsx")
    expect(route).toContain("<PublicProfile")
    expect(route).not.toContain("MemberProfile")
  })

  it("sends a guest who follows to the sign-up prompt, then back", () => {
    expect(page).toContain("make an account to follow")
    expect(page).toContain("i have an account")
    expect(page).toContain("not now")
    expect(followSignupHref("abc")).toBe("/auth?tab=signup&redirectTo=%2Fuser%2Fabc")
    expect(followSigninHref("abc")).toBe("/auth?redirectTo=%2Fuser%2Fabc")
  })

  it("has every state's words", () => {
    for (const text of ["trips made", "times stolen", "follow <span className=\"as-typed\">{first}</span>", "following <span className=\"as-typed\">{first}</span>", "edit profile", "copy link", "add a bio and your city", "loading profile…"]) {
      expect(page).toContain(text)
    }
  })

  it("never says itinerary or plan to the reader", () => {
    const visible = page.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    expect(visible).not.toMatch(/itinerar/i)
    expect(visible).not.toMatch(/\bplans?\b/)
  })
})
