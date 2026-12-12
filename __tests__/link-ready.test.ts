import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import {
  cardDateLine,
  failureText,
  isSentPlan,
  linkPath,
  linkText,
  newDay,
  newStop,
  sentHref,
  shareCard,
  visibilityNote,
  type PlanDraft,
  type ShareCard,
} from "@/lib/start-flow"
import { LinkReady } from "@/components/start/link-ready"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => createElement("a", { href, ...rest }, children),
}))

const draft: PlanDraft = {
  kind: "trip",
  title: " 3 days in nyc ",
  date: "2027-03-05",
  place: "",
  days: [newDay([newStop("check in"), newStop("  ")]), newDay([newStop("hike")]), newDay()],
  visibility: "private",
  cover: "",
  starter: null,
}
const card: ShareCard = { kind: "trip", title: "3 days in nyc", dateLine: "fri, mar 5 to sun, mar 7", countLine: "3 days · 2 stops", visibility: "private", place: "" }
const render = (props: any) => renderToStaticMarkup(createElement(LinkReady, props))

describe("the share card", () => {
  it("shows the dates as a range, one day, or none", () => {
    expect(cardDateLine(draft)).toBe("fri, mar 5 to sun, mar 7")
    expect(cardDateLine({ ...draft, days: [newDay()] })).toBe("fri, mar 5")
    expect(cardDateLine({ ...draft, kind: "plan" })).toBe("fri, mar 5")
    expect(cardDateLine({ ...draft, date: "" })).toBe("no date yet")
  })

  it("counts only the stops friends will see", () => {
    expect(shareCard(draft)).toEqual(card)
    expect(shareCard({ ...draft, kind: "plan", days: [draft.days[0]] }).countLine).toBe("1 stop")
  })

  it("shows the link without https and opens it inside the app", () => {
    expect(linkText("https://tinerary.com/p/nyc")).toBe("tinerary.com/p/nyc")
    expect(linkPath("https://tinerary.com/p/nyc")).toBe("/p/nyc")
    expect(sentHref("trip", "abc")).toBe("/start/plan?type=trip&sent=abc")
  })

  it("says who can see it", () => {
    expect(visibilityNote("private")).toBe("it’s private. only people with the link can see it.")
    expect(visibilityNote("public")).toContain("public")
  })

  it("only trusts a stored sent record that is whole", () => {
    expect(isSentPlan({ ...card, id: "a", url: "https://tinerary.com/p/nyc" })).toBe(true)
    expect(isSentPlan({ ...card, id: "a", url: "javascript:alert(1)" })).toBe(false)
    expect(isSentPlan({ ...card, url: "https://x" })).toBe(false)
    expect(isSentPlan(null)).toBe(false)
  })

  it("explains a failed send in the right words", () => {
    expect(failureText("other", "trip").body).toBe("we couldn’t make your link. your trip is still here, nothing’s lost.")
    expect(failureText("other", "plan").body).toContain("your event is still here")
    expect(failureText("photo", "trip").body).toContain("cover photo")
    expect(failureText("words", "plan").hint).toContain("go back to your event")
  })
})

describe("link ready screen", () => {
  it("shows the card, the link and what next", () => {
    const html = render({ state: "ready", card, url: "https://tinerary.com/p/3-days-in-nyc", id: "abc" })
    expect(html).toContain("add your people")
    expect(html).toContain("link ready")
    expect(html).toContain("tinerary.com/p/3-days-in-nyc")
    expect(html).not.toContain(">https://")
    expect(html).toContain("copy link")
    expect(html).toContain('href="/p/3-days-in-nyc"')
    expect(html).toContain("view your trip")
    expect(html).toContain('href="/itinerary/abc/print"')
    expect(html).toContain("pocket cards to hand out.")
    expect(html).toContain('href="/start"')
    expect(html).toContain("a new trip or event.")
    expect(html).toContain("only people with the link can see it.")
    expect(html.toLowerCase()).not.toContain("itinerary cards")
    expect(html).not.toContain("your plan")
  })

  it("names an event an event", () => {
    const html = render({ state: "ready", card: { ...card, kind: "plan", visibility: "public" }, url: "https://tinerary.com/p/x", id: "abc" })
    expect(html).toContain("view your event")
    expect(html).toContain("anyone can find it on discover and steal it.")
  })

  it("waits with copy off while the link is made", () => {
    const html = render({ state: "sending", card })
    expect(html).toContain("making your link…")
    expect(html).toContain("hang on, this takes a second.")
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*?copy link<\/button>/)
    expect(html).not.toContain("what next")
  })

  it("says it did not send and keeps the trip", () => {
    const html = render({ state: "failed", card, failure: "other" })
    expect(html).toContain('role="alert"')
    expect(html).toContain("that didn’t send")
    expect(html).toContain("try again")
    expect(html).toContain("back to your trip")
    expect(html).toContain("no link yet")
    expect(html).not.toContain("copy link")
  })
})
