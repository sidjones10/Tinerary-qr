/**
 * Story 114: "send to the group chat". The words are Sid's, one version each
 * for the owner, someone on the plan, and home with no plan picked.
 */
import { createElement as el } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) => el("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/growth", () => ({ logGrowthEvent: vi.fn(), countShare: vi.fn(), logGroupChatTap: vi.fn() }))
vi.mock("@/components/app-header", () => ({ AppHeader: () => null }))

import { TripPageView, type TripPageTrip } from "@/components/trip-page/trip-page-view"
import type { TripRsvp } from "@/components/trip-page/use-trip-rsvp"
import { groupChatMessage, groupChatPlans, HOME_MESSAGE, isPhone } from "@/lib/group-chat"
import type { HomePlan } from "@/lib/home"
import type { VisitorKind } from "@/lib/trip-page"

const URL = "https://www.tinerary.com/p/0123456789abcdef0123456789abcdef"

describe("the message", () => {
  it("is the owner's, the guest's, or home's", () => {
    expect(groupChatMessage({ url: URL, madeIt: true })).toBe(`ok i made the plan. tap this and say if you're in. no sign-up. ${URL}`)
    expect(groupChatMessage({ url: URL, madeIt: false })).toBe(`this is the plan. say if you're in. ${URL}`)
    expect(HOME_MESSAGE).toBe("found the thing for planning trips without the group chat dying: tinerary.com")
  })

  it("doesn't ask who's in when the owner turned answers off", () => {
    expect(groupChatMessage({ url: URL, madeIt: true, answersOpen: false })).toBe(`ok i made the plan. ${URL}`)
    expect(groupChatMessage({ url: URL, madeIt: false, answersOpen: false })).toBe(`this is the plan. ${URL}`)
  })
})

describe("what home can send", () => {
  const plan = (id: string, over: Partial<HomePlan> = {}): HomePlan => ({
    id, slug: id, title: id, kind: "trip", startDate: "2027-03-05", endDate: "2027-03-07", dateTbd: false, location: null, isPublic: true,
    isOwner: true, hostName: "", stolenFromName: "", myAnswer: null, cohost: false, goingNames: [], goingCount: 0, createdAt: "", ...over,
  })

  it("offers plans they own or answered, soonest first, and nothing that is over", () => {
    const got = groupChatPlans(
      [
        plan("later", { startDate: "2027-06-01", endDate: "2027-06-02" }),
        plan("undated", { startDate: null, endDate: null, dateTbd: true }),
        plan("over", { startDate: "2026-01-01", endDate: "2026-01-02" }),
        plan("not-answered", { isOwner: false }),
        plan("said-no", { isOwner: false, myAnswer: "no" }),
        plan("in", { isOwner: false, myAnswer: "going", startDate: "2027-02-01", endDate: "2027-02-02" }),
        plan("in-not-shareable", { isOwner: false, myAnswer: "going", isPublic: false }),
      ],
      "2026-12-25",
    )
    expect(got.map((p) => p.id)).toEqual(["in", "later", "undated"])
  })
})

describe("isPhone", () => {
  it("is true for phones, and false for a computer with a touch screen", () => {
    expect(isPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148")).toBe(true)
    expect(isPhone("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36")).toBe(true)
    expect(isPhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36")).toBe(false)
  })
})

describe("the plan page", () => {
  const TRIP: TripPageTrip = { id: "trip-1", slug: "nyc", title: "NYC", isTrip: true, user_id: "o", host_name: "Maya", days: [] }
  const rsvp = { rows: [], done: false, choice: null, name: "", asksName: false, change() {}, reload() {} } as unknown as TripRsvp
  const page = (kind: VisitorKind, trip: Partial<TripPageTrip> = {}) =>
    renderToStaticMarkup(el(TripPageView, { trip: { ...TRIP, ...trip }, kind, isOwner: kind === "owner", signedIn: true, credit: null, rsvp }))
  const buttons = (html: string) => (html.match(/send to the group chat/g) ?? []).length

  it("has one button for the owner and for people on the plan, and none for a stranger", () => {
    expect(buttons(page("owner", { on_plan: true }))).toBe(1)
    expect(buttons(page("invited", { on_plan: true }))).toBe(1)
    expect(buttons(page("visitor", { on_plan: true }))).toBe(1)
    expect(buttons(page("visitor"))).toBe(0)
  })
})
