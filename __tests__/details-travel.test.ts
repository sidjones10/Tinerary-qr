import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { cardDateLine, newDay, newStop, shareCard, type PlanDraft } from "@/lib/start-flow"
import { eventWhenText } from "@/lib/stop-times"
import { tripPreviewDescription } from "@/lib/trip-metadata"

/**
 * Story 57: the "ready to share" card and the link preview say when an event
 * is, to the minute. A trip keeps its date range.
 */

const stop = (name: string, time: string) => ({ ...newStop(name), time })
const event: PlanDraft = {
  kind: "plan",
  title: "Maya's Birthday",
  date: "2026-02-07",
  place: "San Antonio, TX",
  days: [newDay([stop("Dinner at Loro", "19:30"), stop("Drinks", "21:00")])],
  visibility: "private",
  cover: "",
  starter: null,
}

describe("the ready to share card", () => {
  it("gives an event its day and its time", () => {
    expect(cardDateLine(event)).toBe("sat, feb 7 · 7:30 pm")
    expect(shareCard(event).dateLine).toBe("sat, feb 7 · 7:30 pm")
  })

  it("uses the earliest time typed, whatever order the stops are in", () => {
    const days = [newDay([stop("Drinks", "21:00"), stop("Coffee", "09:05"), stop("Lunch", "")])]
    expect(cardDateLine({ ...event, days })).toBe("sat, feb 7 · 9:05 am")
    expect(cardDateLine({ ...event, days: [newDay([stop("Midnight snack", "00:15")])] })).toBe("sat, feb 7 · 12:15 am")
    expect(cardDateLine({ ...event, days: [newDay([stop("Lunch", "12:00")])] })).toBe("sat, feb 7 · 12:00 pm")
  })

  it("an event with no times is just its day, and a stop with no name does not count", () => {
    expect(cardDateLine({ ...event, days: [newDay([stop("Dinner", "")])] })).toBe("sat, feb 7")
    expect(cardDateLine({ ...event, days: [newDay([stop("  ", "19:30")])] })).toBe("sat, feb 7")
    expect(cardDateLine({ ...event, date: "" })).toBe("no date yet")
  })

  it("a trip shows its date range, never one stop's time", () => {
    const trip: PlanDraft = { ...event, kind: "trip", days: [newDay([stop("Check in", "15:00")]), newDay(), newDay()] }
    expect(cardDateLine(trip)).toBe("sat, feb 7 to mon, feb 9")
  })
})

describe("the link preview", () => {
  const CHICAGO = "America/Chicago"

  it("says an event's day and time on the event's own clock", () => {
    // 7:30 pm in Chicago on Feb 7 is 01:30 UTC on Feb 8.
    expect(eventWhenText("2026-02-07", ["2026-02-08T01:30:00+00:00", "2026-02-08T03:00:00+00:00"], CHICAGO)).toBe("sat, feb 7 · 7:30 pm")
    expect(eventWhenText("2026-02-07", ["2026-02-08T03:00:00Z", null, "2026-02-08T01:30:00Z"], CHICAGO)).toBe("sat, feb 7 · 7:30 pm")
  })

  it("is just the day when no stop has a time, and empty with neither", () => {
    expect(eventWhenText("2026-02-07", [null, undefined], CHICAGO)).toBe("sat, feb 7")
    expect(eventWhenText(null, [], CHICAGO)).toBe("")
  })

  it("puts it first in the description, with the place and stops as typed", () => {
    expect(
      tripPreviewDescription({ dateRange: "sat, feb 7 · 7:30 pm", location: "San Antonio, TX", stops: ["Dinner at Loro", "Drinks at The Esquire Tavern"] }),
    ).toBe("sat, feb 7 · 7:30 pm · San Antonio, TX · Dinner at Loro, Drinks at The Esquire Tavern")
  })
})

describe("names are never restyled", () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

  it("has one style that keeps typed words as typed, and it beats every lowercase rule", () => {
    const css = read("app/globals.css")
    expect(css).toMatch(/\.as-typed\s*\{\s*text-transform:\s*none\s*!important;\s*\}/)
    // What someone is typing is not lowercased under their fingers; the hint in an empty field still is.
    expect(css).toMatch(/\ninput,\ntextarea\s*\{\s*text-transform:\s*none;\s*\}/)
    expect(css).toMatch(/input::placeholder,\ntextarea::placeholder\s*\{\s*text-transform:\s*lowercase;\s*\}/)
  })

  it("the trip page marks the title, place, stops and names as typed", () => {
    const page = read("components/trip-page/trip-page-view.tsx")
    expect(page).toMatch(/<h1 className="as-typed[^"]*">\s*\{trip\.title\}/)
    expect(page).toMatch(/<span className="as-typed[^"]*">\{trip\.location\}<\/span>/)
    expect(read("components/brand/day-card.tsx")).toMatch(/<span className="as-typed[^"]*">\{stop\.title\}<\/span>/)
  })

  it("the comment reply email does not restyle anyone's name", () => {
    // Story 44 replaced the one-by-one comment email with the reply email.
    expect(read("lib/activity-emails.ts")).not.toContain("text-transform")
  })

  it("the cancelled alert names the organiser as typed", () => {
    const sql = read("supabase/migrations/107_names_as_typed.sql")
    expect(sql).toContain(`coalesce(v_owner, 'someone') || ' cancelled "'`)
    expect(sql).not.toMatch(/lower\(coalesce\(v_owner/)
  })
})
