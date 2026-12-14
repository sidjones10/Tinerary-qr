/**
 * Story 103: the words about who sees what are true, and the same everywhere.
 *
 * Anyone holding a plan's link sees its addresses, notes and who's in. So no
 * screen says "only people on the plan", the editor, the answer form and the
 * add-people sheet say what the link shows, and the owner of a private plan
 * can switch stealing off.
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

import { TripPageView, type TripPageTrip } from "@/components/trip-page/trip-page-view"
import { AddPeopleBody } from "@/components/add-people-sheet"
import type { TripRsvp } from "@/components/trip-page/use-trip-rsvp"
import type { VisitorKind } from "@/lib/trip-page"
import {
  ADDRESS_LINE,
  canSteal,
  detailLine,
  EVERYONE_LINE,
  LINK_ONLY_LINE,
  LINK_SEES_ALL,
  NAME_PROMISE,
  NOTE_LINE,
  STEAL_LEFT_BEHIND,
  STEAL_SWITCH_LABEL,
} from "@/lib/who-sees"

const root = path.resolve(__dirname, "..")
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")

describe("no screen says 'only people on the plan'", () => {
  const files = (dir: string): string[] =>
    fs.existsSync(path.join(root, dir))
      ? fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => {
          const rel = path.join(dir, d.name)
          if (d.isDirectory()) return files(rel)
          return /\.(tsx?|json|html)$/.test(d.name) ? [rel] : []
        })
      : []

  it("in any component, page, library, email or translation", () => {
    const hits: string[] = []
    for (const file of [...files("components"), ...files("app"), ...files("lib"), ...files("public/locales"), ...files("emails")]) {
      fs.readFileSync(path.join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/only people on (the|this) plan/i.test(line)) hits.push(`${file}:${i + 1}`)
        })
    }
    expect(hits).toEqual([])
  })
})

describe("the words", () => {
  it("say what the story asks, in one place", () => {
    expect(ADDRESS_LINE).toBe("anyone with your link sees this. people who find the plan on discover see the area only.")
    expect(NAME_PROMISE).toBe("anyone with this plan’s link can see your name.")
    expect(LINK_SEES_ALL).toBe("anyone with this link sees the addresses, notes and who’s in. send it only to people you’d tell in person.")
    expect(STEAL_LEFT_BEHIND).toBe("addresses and notes weren’t copied.")
  })

  it("are lowercase", () => {
    for (const line of [ADDRESS_LINE, NOTE_LINE, LINK_ONLY_LINE, EVERYONE_LINE, NAME_PROMISE, LINK_SEES_ALL, STEAL_LEFT_BEHIND, STEAL_SWITCH_LABEL]) {
      expect(line).toBe(line.toLowerCase())
    }
  })

  it("under an address or a note, match the plan", () => {
    expect(detailLine("address", { listed: true, shownToEveryone: false })).toBe(ADDRESS_LINE)
    expect(detailLine("note", { listed: true, shownToEveryone: false })).toBe(NOTE_LINE)
    // A private plan has no discover view: the link is the whole story.
    expect(detailLine("address", { listed: false, shownToEveryone: false })).toBe(LINK_ONLY_LINE)
    expect(detailLine("note", { listed: false, shownToEveryone: true })).toBe(LINK_ONLY_LINE)
    expect(detailLine("address", { listed: true, shownToEveryone: true })).toBe(EVERYONE_LINE)
  })

  it("the editor shows the line under every address and note, and tells a thief what stayed behind", () => {
    const editor = fs.readFileSync(path.join(root, "components/start/plan-editor.tsx"), "utf8")
    expect(editor).toMatch(/\{addressLine\}/)
    expect(editor).toMatch(/\{noteLine\}/)
    expect(editor).toMatch(/STEAL_LEFT_BEHIND/)
  })
})

describe("the add people sheet", () => {
  it("has one line under the link about what the link shows", () => {
    const html = renderToStaticMarkup(el(AddPeopleBody, { title: "maya’s 30th", url: "https://tinerary.com/p/abc", canShare: false }))
    const t = text(html)
    expect(t).toContain(LINK_SEES_ALL.replace(/’/g, "’"))
    // Directly under the link, before the buttons.
    expect(t.indexOf("tinerary.com/p/abc")).toBeLessThan(t.indexOf("anyone with this link sees"))
    expect(t.indexOf("anyone with this link sees")).toBeLessThan(t.indexOf("copy link"))
  })
})

const TRIP: TripPageTrip = {
  id: "trip-1",
  slug: "abc",
  title: "maya’s 30th",
  isTrip: false,
  location: "san antonio",
  start_date: "2027-03-05",
  end_date: "2027-03-05",
  user_id: "owner-id",
  host_name: "Maya",
  days: [{ day: 1, date: "2027-03-05", activities: [{ id: "s1", title: "drinks" }] }],
}

const rsvp = { rows: [], done: false, choice: null, name: "", asksName: false, change: () => {}, reload: () => {} } as unknown as TripRsvp

const page = (kind: VisitorKind, trip: TripPageTrip) =>
  text(renderToStaticMarkup(el(TripPageView, { trip, kind, isOwner: kind === "owner", signedIn: true, credit: null, rsvp })))

describe("stealing a private plan", () => {
  it("is on by default and only the owner's switch turns it off", () => {
    expect(canSteal({ listed: false })).toBe(true)
    expect(canSteal({ listed: false, allow_link_steal: true })).toBe(true)
    expect(canSteal({ listed: false, allow_link_steal: false })).toBe(false)
    // Plans on discover can always be stolen.
    expect(canSteal({ listed: true, allow_link_steal: false })).toBe(true)
  })

  it("the owner of a private plan sees the switch; on discover there is none", () => {
    expect(page("owner", { ...TRIP, listed: false })).toContain(STEAL_SWITCH_LABEL)
    expect(page("owner", { ...TRIP, listed: true })).not.toContain(STEAL_SWITCH_LABEL)
  })

  it("with the switch off, a visitor gets no steal button", () => {
    expect(page("visitor", { ...TRIP, listed: false })).toContain("steal this event")
    expect(page("visitor", { ...TRIP, listed: false, allow_link_steal: false })).not.toContain("steal this")
    expect(page("visitor", { ...TRIP, listed: true, allow_link_steal: false })).toContain("steal this event")
  })
})
