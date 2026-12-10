import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import {
  addDay,
  addStop,
  blockedText,
  canRemoveDay,
  countLine,
  dayDateIso,
  dayDateText,
  deleteStop,
  draftFromStarter,
  editStop,
  endDateIso,
  MAX_DAYS,
  movedText,
  moveStopToDay,
  newDay,
  newStop,
  normalizeDraft,
  readySummary,
  removeDay,
  setEndDate,
  shiftStop,
  stopAfterEnter,
  stopsToSend,
  type PlanDraft,
} from "@/lib/start-flow"
import { dayNumber, groupStopsByDay } from "@/lib/stop-times"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("type=trip&starter=weekend-away"),
  useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
  usePathname: () => "/start/plan",
}))
vi.mock("@/providers/auth-provider", () => ({ useAuth: () => ({ user: null, isLoading: false }) }))

function trip(): PlanDraft {
  const draft = draftFromStarter("trip", null)
  return {
    ...draft,
    title: "austin",
    date: "2027-03-05",
    days: [newDay([newStop("check in"), newStop("dinner")]), newDay([newStop("hike")]), newDay()],
  }
}
const names = (draft: Pick<PlanDraft, "days">) => draft.days.map((d) => d.stops.map((s) => s.name))

describe("step 3: a new draft", () => {
  it("starts link-only with one empty day and no cover", () => {
    const draft = draftFromStarter("trip", null)
    expect(draft.visibility).toBe("link")
    expect(draft.cover).toBe("")
    expect(draft.days).toHaveLength(1)
    expect(blockedText(draft)).toBe("add at least one stop to send it.")
  })

  it("says why send is off, and nothing once it can be sent", () => {
    const draft = trip()
    expect(blockedText(draft)).toBe("")
    expect(blockedText({ ...draft, title: " " })).toBe("give it a title and name at least one stop to send it.")
    expect(blockedText({ ...draft, days: [newDay([newStop("")])] })).toBe("give it a title and name at least one stop to send it.")
  })

  it("counts days and stops for a trip, stops only for an event", () => {
    expect(countLine(trip())).toBe("3 days · 3 stops")
    expect(countLine({ kind: "plan", days: [newDay([newStop("a")])] })).toBe("1 stop")
    expect(readySummary(trip())).toBe("3 days · 3 stops · link only")
    expect(readySummary({ ...trip(), visibility: "discover" })).toBe("3 days · 3 stops · on discover")
  })
})

describe("step 3: stops", () => {
  it("adds a stop to the end of a day and returns its id", () => {
    const draft = trip()
    const added = addStop(draft.days, draft.days[1].id)
    expect(added.days[1].stops).toHaveLength(2)
    expect(added.days[1].stops[1].id).toBe(added.stopId)
    expect(added.days[0]).toBe(draft.days[0])
  })

  it("enter keeps the stop and opens the next one under it", () => {
    const draft = trip()
    const first = draft.days[0].stops[0]
    const next = stopAfterEnter(draft.days, first.id)
    expect(next.days[0].stops.map((s) => s.name)).toEqual(["check in", "", "dinner"])
    expect(next.focusId).toBe(next.days[0].stops[1].id)
  })

  it("enter on an unnamed stop adds nothing, and an empty stop below is reused", () => {
    const blank = newStop("")
    const days = [newDay([newStop("a"), blank])]
    expect(stopAfterEnter(days, blank.id)).toEqual({ days, focusId: null })
    const reused = stopAfterEnter(days, days[0].stops[0].id)
    expect(reused.days).toBe(days)
    expect(reused.focusId).toBe(blank.id)
  })

  it("edits, reorders within the day and deletes", () => {
    const draft = trip()
    const [a, b] = draft.days[0].stops
    expect(editStop(draft.days, b.id, { time: "19:30", note: "book ahead" })[0].stops[1]).toMatchObject({ name: "dinner", time: "19:30", note: "book ahead" })
    expect(names({ days: shiftStop(draft.days, a.id, 1) })[0]).toEqual(["dinner", "check in"])
    expect(names({ days: shiftStop(draft.days, a.id, -1) })[0]).toEqual(["check in", "dinner"])
    expect(names({ days: deleteStop(draft.days, a.id) })).toEqual([["dinner"], ["hike"], []])
  })

  it("moves a stop to the end of another day and says so", () => {
    const draft = trip()
    const dinner = draft.days[0].stops[1]
    const moved = moveStopToDay(draft.days, dinner.id, draft.days[1].id)
    expect(names({ days: moved })).toEqual([["check in"], ["hike", "dinner"], []])
    expect(moveStopToDay(draft.days, dinner.id, draft.days[0].id)).toBe(draft.days)
    expect(movedText(dinner, 2)).toBe("dinner moved to day 2.")
    expect(movedText({ name: " " }, 3)).toBe("that stop moved to day 3.")
  })
})

describe("step 3: days and dates", () => {
  it("adds days up to the limit and removes only empty ones", () => {
    const draft = trip()
    expect(addDay(draft.days)).toHaveLength(4)
    const full = Array.from({ length: MAX_DAYS }, () => newDay())
    expect(addDay(full)).toBe(full)
    expect(canRemoveDay(draft.days, draft.days[2].id)).toBe(true)
    expect(canRemoveDay(draft.days, draft.days[0].id)).toBe(false)
    expect(removeDay(draft.days, draft.days[2].id)).toHaveLength(2)
    const one = [newDay()]
    expect(removeDay(one, one[0].id)).toBe(one)
  })

  it("dates each day from the start and ends on the last day", () => {
    const draft = trip()
    expect(dayDateIso(draft, 1)).toBe("2027-03-06")
    expect(endDateIso(draft)).toBe("2027-03-07")
    expect(dayDateText("2027-03-05")).toBe("fri, mar 5")
    expect(dayDateText("")).toBe("")
    expect(endDateIso({ ...draft, date: "" })).toBe("")
    expect(endDateIso({ date: "2027-02-27", days: draft.days })).toBe("2027-03-01")
  })

  it("a later end date adds empty days", () => {
    const change = setEndDate(trip(), "2027-03-09")
    expect(change.days).toHaveLength(5)
    expect(change.message).toBe("")
  })

  it("an earlier end date drops empty days but never a day with stops", () => {
    const draft = trip()
    expect(setEndDate(draft, "2027-03-06").days).toHaveLength(2)
    const stuck = setEndDate(draft, "2027-03-05")
    expect(names(stuck)).toEqual([["check in", "dinner"], ["hike"]])
    expect(stuck.message).toBe("day 2 still has stops. move or delete them to end the trip sooner.")
  })

  it("refuses an end before the start, and counts back when there is no start", () => {
    const draft = trip()
    expect(setEndDate(draft, "2027-03-01")).toMatchObject({ date: "2027-03-05", message: "the end date can’t be before the start date." })
    expect(setEndDate({ ...draft, date: "" }, "2027-03-10").date).toBe("2027-03-08")
    expect(setEndDate(draft, "2027-06-01").days).toBe(draft.days)
  })
})

describe("step 3: saved drafts", () => {
  it("brings a draft saved before days forward without losing its stops", () => {
    const old = { kind: "trip", title: "t", date: "", place: "", stops: [{ id: "a", name: "one" }], starter: null }
    const draft = normalizeDraft(old)!
    expect(draft.days).toHaveLength(1)
    expect(draft.days[0].stops[0]).toEqual({ id: "a", name: "one", time: "", address: "", note: "" })
    expect(draft.visibility).toBe("link")
  })

  it("keeps an event to one list and never gives it a cover", () => {
    const draft = normalizeDraft({ ...trip(), kind: "plan", cover: "data:x" })!
    expect(draft.days).toHaveLength(1)
    expect(draft.days[0].stops.map((s) => s.name)).toEqual(["check in", "dinner", "hike"])
    expect(draft.cover).toBe("")
    expect(normalizeDraft({ kind: "trip" })).toBeNull()
  })
})

describe("step 3: what is sent", () => {
  it("sends named stops on their day with their details", () => {
    const draft = trip()
    draft.days[0].stops[1] = { ...draft.days[0].stops[1], time: "19:30", address: " 12 main st ", note: " book ahead " }
    draft.days[1].stops.push(newStop("  "))
    expect(stopsToSend(draft)).toEqual([
      { title: "check in", day: "Day 1", date: "2027-03-05" },
      { title: "dinner", time: "19:30", location: "12 main st", description: "book ahead", day: "Day 1", date: "2027-03-05" },
      { title: "hike", day: "Day 2", date: "2027-03-06" },
    ])
  })

  it("stores no time when there is no date to put it on, and no day on an event", () => {
    const stop = { ...newStop("dinner"), time: "19:30" }
    expect(stopsToSend({ kind: "trip", date: "", days: [newDay([stop])] })).toEqual([{ title: "dinner", day: "Day 1" }])
    expect(stopsToSend({ kind: "plan", date: "2027-03-05", days: [newDay([stop])] })).toEqual([{ title: "dinner", time: "19:30", date: "2027-03-05" }])
  })
})

describe("days on the trip page", () => {
  const at = (day: number, hour: number) => new Date(2027, 2, day, hour).toISOString()

  it("reads the organiser's day number", () => {
    expect(dayNumber("Day 2")).toBe(2)
    expect(dayNumber(" day 12 ")).toBe(12)
    expect(dayNumber("Day 0")).toBeNull()
    expect(dayNumber("friday")).toBeNull()
    expect(dayNumber(null)).toBeNull()
  })

  it("keeps untimed stops on the day they were put on", () => {
    const days = groupStopsByDay([
      { title: "check in", day: "Day 1", start_time: null, order_index: 0 },
      { title: "dinner", day: "Day 1", start_time: at(5, 19), order_index: 1 },
      { title: "hike", day: "Day 2", start_time: null, order_index: 2 },
      { title: "brunch", day: "Day 3", start_time: at(7, 11), order_index: 3 },
    ])
    expect(days.map((d) => d.number)).toEqual([1, 2, 3])
    expect(days.map((d) => d.stops.map((s) => s.title))).toEqual([["check in", "dinner"], ["hike"], ["brunch"]])
    expect(days[0].date?.getDate()).toBe(5)
    expect(days[1].date).toBeNull()
  })

  it("keeps day order for a trip with no dates at all", () => {
    const days = groupStopsByDay([
      { title: "b", day: "Day 2", start_time: null, order_index: 1 },
      { title: "a", day: "Day 1", start_time: null, order_index: 0 },
    ])
    expect(days.map((d) => d.stops[0].title)).toEqual(["a", "b"])
  })

  it("still groups older timed stops by date, undated last", () => {
    const days = groupStopsByDay([
      { title: "loose", start_time: null, order_index: 0 },
      { title: "late", start_time: at(6, 9), order_index: 1 },
      { title: "early", start_time: at(5, 9), order_index: 2 },
    ])
    expect(days.map((d) => d.stops[0].title)).toEqual(["early", "late", "loose"])
    expect(days.map((d) => d.number)).toEqual([null, null, null])
  })
})

describe("step 3: loading a starter", () => {
  it("shows the loading state with send off", async () => {
    const { PlanEditor } = await import("@/components/start/plan-editor")
    const html = renderToStaticMarkup(createElement(PlanEditor))
    expect(html).toContain("loading your starter…")
    expect(html).toContain("hang on, almost there.")
    expect(html).toMatch(/<button[^>]*disabled[^>]*>send the link<\/button>/)
    expect(html).toContain("step 3 of 3")
  })
})
