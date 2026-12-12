/**
 * Story 65: "add people" replaces "send the link". The final create button
 * and the owner's share button read "add people" and open one sheet: the
 * link with "copy link", "share", "email it", and one line saying anyone
 * with the link can answer.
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
import { AddPeopleBody, ADD_PEOPLE_LINE, emailItHref } from "@/components/add-people-sheet"
import { LinkReady } from "@/components/start/link-ready"
import type { TripRsvp } from "@/components/trip-page/use-trip-rsvp"
import type { VisitorKind, WhosInRow } from "@/lib/trip-page"

const root = path.resolve(__dirname, "..")
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ")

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

const rsvp = (rows: WhosInRow[] | null): TripRsvp =>
  ({ rows, done: false, choice: null, name: "", asksName: false, change: () => {}, reload: () => {} }) as unknown as TripRsvp

const page = (kind: VisitorKind, rows: WhosInRow[] | null = []) =>
  renderToStaticMarkup(el(TripPageView, { trip: TRIP, kind, isOwner: kind === "owner", signedIn: true, credit: null, rsvp: rsvp(rows) }))

describe("the owner's trip page", () => {
  it("the share button reads add people, not copy link", () => {
    const html = page("owner")
    expect(html).toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*add people<\/button>/)
    expect(text(html)).not.toContain("copy link")
  })

  it("with no answers yet, who's in offers 'nobody yet. add people' as a button", () => {
    const html = page("owner", [])
    expect(html).toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*nobody yet\. add people(?:(?!<\/button>)[\s\S])*<\/button>/)
  })

  it("once someone has answered, the empty-state button is gone", () => {
    const html = page("owner", [{ first_name: "Ana", response: "going" } as WhosInRow])
    expect(text(html)).not.toContain("nobody yet")
  })

  it("visitors and invited friends keep copy link and never see add people", () => {
    for (const kind of ["visitor", "invited"] as VisitorKind[]) {
      const t = text(page(kind))
      expect(t).toContain("copy link")
      expect(t).not.toContain("add people")
      expect(t).not.toContain("nobody yet")
    }
  })
})

describe("the add people sheet", () => {
  const url = "https://tinerary.com/p/nyc-weekend?share=1"
  const body = (canShare: boolean) => renderToStaticMarkup(el(AddPeopleBody, { title: TRIP.title, url, canShare }))

  it("has the link, copy link, email it and the one line", () => {
    const t = text(body(false))
    expect(t).toContain("tinerary.com/p/nyc-weekend?share=1")
    expect(t).toContain("copy link")
    expect(t).toContain("email it")
    expect(t).toContain(ADD_PEOPLE_LINE)
    expect(ADD_PEOPLE_LINE).toBe("anyone with this link can answer. no sign-up, just a first name.")
  })

  it("offers share only where the device has a share sheet", () => {
    expect(text(body(false))).not.toMatch(/\bshare\b(?!=)/)
    expect(body(true)).toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*share<\/button>/)
  })

  it("email it opens the mail app with the title and link filled in", () => {
    const href = emailItHref("NYC & friends", url)
    expect(href.startsWith("mailto:?")).toBe(true)
    const q = new URLSearchParams(href.slice("mailto:?".length).replace(/\+/g, "%2B"))
    expect(q.get("subject")).toBe("NYC & friends")
    expect(q.get("body")).toContain(url)
    expect(body(false)).toContain(`href="${emailItHref(TRIP.title, url).replace(/&/g, "&amp;")}"`)
  })
})

describe("the screen after creating", () => {
  const card = { kind: "trip" as const, title: "3 days in nyc", dateLine: "fri, mar 5", countLine: "1 stop", visibility: "private" as const }
  it("is titled add your people and has the same sheet contents", () => {
    const t = text(renderToStaticMarkup(el(LinkReady, { state: "ready", card, url: "https://tinerary.com/p/x?share=1", id: "abc" })))
    expect(t).toContain("add your people")
    expect(t).not.toContain("ready to share")
    expect(t).toContain("copy link")
    expect(t).toContain("email it")
    expect(t).toContain(ADD_PEOPLE_LINE)
  })
})

describe("send the link is gone", () => {
  const files = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => {
      const rel = path.join(dir, d.name)
      if (d.isDirectory()) return files(rel)
      return /\.(tsx?|json)$/.test(d.name) ? [rel] : []
    })

  it("no screen, email, alert or help answer says it", () => {
    const hits: string[] = []
    for (const file of [...files("components"), ...files("app"), ...files("lib"), ...files("public/locales")]) {
      fs.readFileSync(path.join(root, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          const code = line.trim()
          if (/^(\/\/|\*|\/\*)/.test(code)) return // comments describe history, not the interface
          if (code.includes(".replace(/\\bsend the link")) return // the rewrite of old stored alerts
          if (/send the link/i.test(code)) hits.push(`${file}:${i + 1}`)
        })
    }
    expect(hits).toEqual([])
  })

  it("the final create button reads add people", () => {
    const editor = fs.readFileSync(path.join(root, "components/start/plan-editor.tsx"), "utf8")
    expect(editor).toMatch(/>\s*add people\s*<\/button>/)
  })
})
