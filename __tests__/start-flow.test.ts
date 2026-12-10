import { describe, expect, it } from "vitest"
import {
  canSend,
  draftFromStarter,
  isValidDraft,
  moveStop,
  namedStops,
  newStop,
  parseKind,
  planHref,
  stopCountText,
  storedKind,
  todayIso,
} from "@/lib/start-flow"
import { isTripKind, tripDateLine, tripTypeLabel } from "@/lib/trip-type"

const starter = { slug: "birthday-dinner", name: "birthday dinner", description: "", stops: ["dinner", "drinks", "after"], kind: "plan" as const }

describe("start flow", () => {
  it("reads the type from the URL, defaulting to plan", () => {
    expect(parseKind("trip")).toBe("trip")
    expect(parseKind("plan")).toBe("plan")
    expect(parseKind(null)).toBe("plan")
    expect(parseKind("nonsense")).toBe("plan")
  })

  it("stores a plan as the existing event type", () => {
    expect(storedKind("plan")).toBe("event")
    expect(storedKind("trip")).toBe("trip")
  })

  it("builds a draft from a starter with its default stops", () => {
    const draft = draftFromStarter("plan", starter)
    expect(draft.title).toBe("birthday dinner")
    expect(draft.days).toHaveLength(1)
    expect(draft.days[0].stops.map((s) => s.name)).toEqual(["dinner", "drinks", "after"])
    expect(new Set(draft.days[0].stops.map((s) => s.id)).size).toBe(3)
    expect(isValidDraft(draft)).toBe(true)
  })

  it("starts from scratch with no stops", () => {
    const draft = draftFromStarter("trip", null)
    expect(draft.title).toBe("untitled trip")
    expect(draft.days).toHaveLength(1)
    expect(draft.days[0].stops).toEqual([])
    expect(canSend(draft)).toBe(false)
  })

  it("reorders stops and ignores moves off either end", () => {
    const stops = draftFromStarter("plan", starter).days[0].stops
    expect(moveStop(stops, 0, 1).map((s) => s.name)).toEqual(["drinks", "dinner", "after"])
    expect(moveStop(stops, 2, -1).map((s) => s.name)).toEqual(["dinner", "after", "drinks"])
    expect(moveStop(stops, 0, -1)).toBe(stops)
    expect(moveStop(stops, 2, 1)).toBe(stops)
  })

  it("needs a title and one named stop before sending", () => {
    const draft = draftFromStarter("plan", starter)
    expect(canSend(draft)).toBe(true)
    expect(canSend({ ...draft, title: "  " })).toBe(false)
    expect(canSend({ ...draft, days: [{ id: "d", stops: [newStop("  ")] }] })).toBe(false)
    expect(namedStops([newStop(" dinner "), newStop("")])).toEqual(["dinner"])
  })

  it("counts stops in words", () => {
    expect(stopCountText(0)).toBe("0 stops")
    expect(stopCountText(1)).toBe("1 stop")
    expect(stopCountText(3)).toBe("3 stops")
  })

  it("links to the editor with and without a starter", () => {
    expect(planHref("plan")).toBe("/start/plan?type=plan")
    expect(planHref("trip", "weekend-away")).toBe("/start/plan?type=trip&starter=weekend-away")
  })

  it("formats today in local time", () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05")
  })
})

describe("trip type label", () => {
  it("uses the organiser's choice when there is one", () => {
    expect(isTripKind("trip", "2026-02-07", "2026-02-07")).toBe(true)
    expect(isTripKind("event", "2026-02-07", "2026-02-09")).toBe(false)
  })

  it("falls back to the dates for older itineraries", () => {
    expect(isTripKind(null, "2026-02-07", "2026-02-09")).toBe(true)
    expect(isTripKind(undefined, "2026-02-07", "2026-02-07")).toBe(false)
  })

  it("says Trip or Event on cards and pages", () => {
    expect(tripTypeLabel(true)).toBe("Trip")
    expect(tripTypeLabel(false)).toBe("Event")
  })

  it("does not show a placeholder date as if it were chosen", () => {
    expect(tripDateLine("2026-02-07", "2026-02-07", true)).toBe("no date yet")
    expect(tripDateLine("2026-02-07", "2026-02-07", false)).toBe("Feb 7, 2026")
  })
})
