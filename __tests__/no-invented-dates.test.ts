import { afterEach, describe, expect, it } from "vitest"
import {
  formatTripDates,
  hasTripDate,
  localToday,
  NO_DATE_LABEL,
  PRINT_NO_DATE_LABEL,
  tripDateLabel,
  tripStartSortValue,
  tripStatus,
} from "@/lib/trip-dates"
import { tripDateLine } from "@/lib/trip-type"
import {
  formatStopTime,
  groupStopsByDay,
  parseClockTime,
  sortStops,
  stopStartTime,
  stopTimeInputValue,
} from "@/lib/stop-times"

const ORIGINAL_TZ = process.env.TZ
const inZone = <T,>(zone: string, run: () => T): T => {
  process.env.TZ = zone
  try {
    return run()
  } finally {
    process.env.TZ = ORIGINAL_TZ
  }
}
afterEach(() => {
  process.env.TZ = ORIGINAL_TZ
})

const ZONES = ["Pacific/Honolulu", "America/Chicago", "UTC", "Asia/Tokyo", "Pacific/Kiritimati"]

/** The trip's own time zone. Stop times are read and written on its clock, whatever zone the code runs in. */
const TZ = "America/Chicago"

describe("a trip with no date", () => {
  it("says so instead of showing a date", () => {
    expect(NO_DATE_LABEL).toBe("no date yet")
    expect(tripDateLine(null, null)).toBe("no date yet")
    expect(tripDateLine(undefined, undefined, false)).toBe("no date yet")
    expect(tripDateLine("", "")).toBe("no date yet")
  })

  it("prints as 'date tbd'", () => {
    expect(tripDateLabel(null, null, false, PRINT_NO_DATE_LABEL)).toBe("date tbd")
  })

  it("ignores a placeholder date on rows flagged as undecided", () => {
    expect(tripDateLine("2026-12-09", "2026-12-09", true)).toBe("no date yet")
    expect(hasTripDate("2026-12-09", true)).toBe(false)
  })

  it("still shows a real date", () => {
    expect(tripDateLine("2026-12-09", "2026-12-09", false)).toBe("Dec 9, 2026")
    expect(hasTripDate("2026-12-09")).toBe(true)
  })

  it("counts as upcoming and sorts apart from dated trips", () => {
    expect(tripStatus(null, null, "2026-12-09")).toBe("upcoming")
    expect(tripStatus("2020-01-01", "2020-01-01", "2026-12-09", true)).toBe("upcoming")
    expect(tripStartSortValue(null)).toBe(Number.POSITIVE_INFINITY)
    expect(tripStartSortValue("2026-12-09")).toBe(Date.UTC(2026, 11, 9))
  })
})

describe("stops without a time", () => {
  it("are stored with no time, never 'now'", () => {
    expect(stopStartTime("2026-12-09", "", TZ)).toBeNull()
    expect(stopStartTime("2026-12-09", undefined, TZ)).toBeNull()
    expect(stopStartTime("2026-12-09", "sometime", TZ)).toBeNull()
  })

  it("have no time to store when the trip has no date either", () => {
    expect(stopStartTime(null, "19:30", TZ)).toBeNull()
    expect(stopStartTime(undefined, undefined, TZ)).toBeNull()
  })

  it("are shown with no time", () => {
    expect(formatStopTime(null, TZ)).toBe("")
    expect(formatStopTime(undefined, TZ)).toBe("")
    expect(stopTimeInputValue(null, TZ)).toBe("")
  })

  it("keep the organiser's order and are not dropped from a day", () => {
    const stops = [
      { title: "dinner", start_time: null, order_index: 0 },
      { title: "drinks", start_time: null, order_index: 1 },
      { title: "after", start_time: null, order_index: 2 },
    ]
    expect(sortStops([stops[2], stops[0], stops[1]]).map((s) => s.title)).toEqual(["dinner", "drinks", "after"])
    const days = groupStopsByDay(stops, TZ)
    expect(days).toHaveLength(1)
    expect(days[0].date).toBeNull()
    expect(days[0].stops).toHaveLength(3)
  })

  it("do not reorder timed stops around them", () => {
    const mixed = [
      { title: "a", start_time: "2026-12-09T20:00:00Z", order_index: 0 },
      { title: "b", start_time: null, order_index: 1 },
      { title: "c", start_time: "2026-12-09T18:00:00Z", order_index: 2 },
    ]
    expect(sortStops(mixed).map((s) => s.title)).toEqual(["a", "b", "c"])
  })
})

describe("stops with a time", () => {
  it("parse 24-hour and am/pm times", () => {
    expect(parseClockTime("19:30")).toEqual({ hours: 19, minutes: 30 })
    expect(parseClockTime("7:30 PM")).toEqual({ hours: 19, minutes: 30 })
    expect(parseClockTime("12:05 am")).toEqual({ hours: 0, minutes: 5 })
    expect(parseClockTime("25:00")).toBeNull()
  })

  it("sort by time when every stop has one", () => {
    const stops = [
      { title: "late", start_time: "2026-12-09T22:00:00Z", order_index: 0 },
      { title: "early", start_time: "2026-12-09T09:00:00Z", order_index: 1 },
    ]
    expect(sortStops(stops).map((s) => s.title)).toEqual(["early", "late"])
  })
})

describe("a date near midnight", () => {
  it("is the same calendar day in every timezone", () => {
    for (const zone of ZONES) {
      inZone(zone, () => {
        expect(formatTripDates("2026-12-31", "2026-12-31")).toBe("Dec 31, 2026")
        expect(formatTripDates("2026-12-31", "2027-01-01")).toBe("Dec 31, 2026 – Jan 1, 2027")
        expect(tripDateLine("2026-03-01", "2026-03-01")).toBe("Mar 1, 2026")
      })
    }
  })

  it("does not move when the stored value carries a midnight UTC time", () => {
    for (const zone of ZONES) {
      inZone(zone, () => {
        expect(formatTripDates("2026-03-01T00:00:00+00:00", null)).toBe("Mar 1, 2026")
      })
    }
  })

  it("takes 'today' from the viewer's clock, not UTC", () => {
    // 11:30 pm on Dec 9 in Chicago is already Dec 10 in UTC.
    inZone("America/Chicago", () => {
      const lateEvening = new Date("2026-12-10T05:30:00Z")
      expect(localToday(lateEvening)).toBe("2026-12-09")
      expect(tripStatus("2026-12-09", "2026-12-09", localToday(lateEvening))).toBe("ongoing")
      expect(tripStatus("2026-12-10", "2026-12-10", localToday(lateEvening))).toBe("upcoming")
    })
  })

  it("keeps an 11:30 pm stop on its own day", () => {
    for (const zone of ZONES) {
      inZone(zone, () => {
        const stored = stopStartTime("2026-12-09", "23:30", TZ)!
        expect(stopTimeInputValue(stored, TZ)).toBe("23:30")
        expect(formatStopTime(stored, TZ)).toBe("11:30 PM")
        const [day] = groupStopsByDay([{ start_time: stored, order_index: 0 }], TZ)
        expect(day.date?.getDate()).toBe(9)
        expect(day.date?.getMonth()).toBe(11)
      })
    }
  })

  it("keeps a just-after-midnight stop on the next day", () => {
    inZone("America/Chicago", () => {
      const days = groupStopsByDay([
        { start_time: stopStartTime("2026-12-09", "23:30", TZ), order_index: 0 },
        { start_time: stopStartTime("2026-12-10", "00:15", TZ), order_index: 1 },
      ], TZ)
      expect(days.map((d) => d.date?.getDate())).toEqual([9, 10])
    })
  })
})
