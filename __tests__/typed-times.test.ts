import { describe, expect, it } from "vitest"
import { parseTypedTime, typedTimeText, typedTimeValue } from "@/lib/stop-times"
import { blockedText, deleteStopWithUndo, restoreStop, stopsToSend, unreadableTime, type PlanDay, type PlanDraft } from "@/lib/start-flow"

/**
 * Story 71: times that were typed get saved.
 *
 * A time is typed into a plain text box. Every common way of writing one is
 * understood; anything that isn't stays in the box, is called out, and stops
 * the plan from going out with a stop that silently lost its time.
 */

const hm = (hours: number, minutes: number) => ({ hours, minutes })

describe("parseTypedTime understands the ways people type a time", () => {
  const cases: [string, { hours: number; minutes: number }][] = [
    ["7", hm(7, 0)],
    ["7pm", hm(19, 0)],
    ["7 pm", hm(19, 0)],
    ["7PM", hm(19, 0)],
    ["7p", hm(19, 0)],
    ["7:30", hm(7, 30)],
    ["19:30", hm(19, 30)],
    ["730 pm", hm(19, 30)],
    ["730pm", hm(19, 30)],
    ["1930", hm(19, 30)],
    ["7:30 PM", hm(19, 30)],
    ["7:30 p.m.", hm(19, 30)],
    ["7.30pm", hm(19, 30)],
    ["12am", hm(0, 0)],
    ["12 pm", hm(12, 0)],
    ["12:15 am", hm(0, 15)],
    ["00:00", hm(0, 0)],
    ["  9:05 am ", hm(9, 5)],
    ["noon", hm(12, 0)],
    ["midnight", hm(0, 0)],
  ]
  for (const [typed, expected] of cases) {
    it(`"${typed}"`, () => expect(parseTypedTime(typed)).toEqual(expected))
  }

  for (const typed of ["", "abc", "25", "7:75", "13pm", "0am", "7:3", "seven", "7:30 xm", "12345"]) {
    it(`"${typed}" is not a time`, () => expect(parseTypedTime(typed)).toBeNull())
  }
})

describe("what the editor keeps", () => {
  it("a time it understands is kept as 24-hour clock", () => {
    expect(typedTimeValue("730 pm")).toBe("19:30")
    expect(typedTimeValue("7")).toBe("07:00")
  })

  it("anything else is kept exactly as typed, never cleared", () => {
    expect(typedTimeValue("abc")).toBe("abc")
    expect(typedTimeValue("7:3")).toBe("7:3")
  })

  it("an empty box is no time", () => {
    expect(typedTimeValue("   ")).toBe("")
  })

  it("shows a kept time the way the page writes one, and an unreadable one as typed", () => {
    expect(typedTimeText("19:30")).toBe("7:30 pm")
    expect(typedTimeText("07:00")).toBe("7:00 am")
    expect(typedTimeText("abc")).toBe("abc")
    expect(typedTimeText("")).toBe("")
  })
})

const draftWith = (time: string): Pick<PlanDraft, "kind" | "date" | "title" | "days"> => ({
  kind: "plan",
  date: "2027-03-05",
  title: "birthday dinner",
  days: [{ id: "d1", stops: [{ id: "s1", name: "dinner", time, address: "", note: "" }] }],
})

describe("a time that can't be read never goes out silently", () => {
  it("blocks sending and saving, and says which time", () => {
    expect(unreadableTime(draftWith("abc"))).toBe("abc")
    expect(blockedText(draftWith("abc"))).toBe("“abc” isn’t a time we can read, like 7:30 pm. fix it to send it.")
  })

  it("a readable time doesn't block anything and is sent", () => {
    expect(blockedText(draftWith("19:30"))).toBe("")
    expect(stopsToSend(draftWith("19:30"))[0].time).toBe("19:30")
  })

  it("a time typed before the change (\"19:30\" from the old picker) still reads", () => {
    expect(unreadableTime(draftWith("19:30"))).toBe("")
  })
})

describe("deleting a stop can be undone", () => {
  const days: PlanDay[] = [
    { id: "d1", stops: [{ id: "a", name: "coffee", time: "", address: "", note: "" }] },
    {
      id: "d2",
      stops: [
        { id: "b", name: "lunch", time: "12:00", address: "", note: "" },
        { id: "c", name: "dinner", time: "19:30", address: "x", note: "y" },
        { id: "e", name: "bar", time: "", address: "", note: "" },
      ],
    },
  ]

  it("puts the stop back where it was, with everything typed in it", () => {
    const { days: without, removed } = deleteStopWithUndo(days, "c")
    expect(without[1].stops.map((s) => s.id)).toEqual(["b", "e"])
    expect(removed).toEqual({ dayId: "d2", index: 1, stop: days[1].stops[1] })
    expect(restoreStop(without, removed!)).toEqual(days)
  })

  it("puts it at the end of its day when the day has since got shorter", () => {
    const { days: without, removed } = deleteStopWithUndo(days, "e")
    const shorter = without.map((d) => (d.id === "d2" ? { ...d, stops: d.stops.slice(0, 1) } : d))
    expect(restoreStop(shorter, removed!)[1].stops.map((s) => s.id)).toEqual(["b", "e"])
  })

  it("puts it on the first day when its day has gone", () => {
    const { days: without, removed } = deleteStopWithUndo(days, "c")
    const dayGone = without.filter((d) => d.id !== "d2")
    expect(restoreStop(dayGone, removed!)[0].stops.map((s) => s.id)).toEqual(["a", "c"])
  })

  it("doesn't put it back twice", () => {
    const { days: without, removed } = deleteStopWithUndo(days, "c")
    const once = restoreStop(without, removed!)
    expect(restoreStop(once, removed!)).toEqual(once)
  })
})
