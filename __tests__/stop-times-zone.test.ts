import { afterEach, describe, expect, it } from "vitest"
import { draftFromTrip, tripChanges } from "@/lib/draft-store"
import { buildCards } from "@/lib/pocket-cards"
import { formatStopTime, groupStopsByDay, stopDay, stopStartTime, stopTimeInputValue, tripTimeZone } from "@/lib/stop-times"
import { buildTripDays } from "@/lib/trip-days"
import { toPublicTripPage } from "@/lib/trip-page-server"
import { DEFAULT_TIMEZONE } from "@/lib/timezone"

/**
 * Story 52: a stop's time is a wall-clock time where the trip is.
 * "7:30 pm" means 7:30 pm there, for the server (UTC) and for a viewer in any
 * zone. Each check runs with the machine's clock in several zones and has to
 * give the same answer in all of them.
 */

const CHICAGO = "America/Chicago"
const RUNTIME_ZONES = ["UTC", "America/Los_Angeles", "Europe/London", "Asia/Tokyo", "Pacific/Auckland"]

const original = process.env.TZ
afterEach(() => {
  if (original === undefined) delete process.env.TZ
  else process.env.TZ = original
})

/** Run `check` with the machine in each zone and return what it gave, which must be the same everywhere. */
function everywhere<T>(check: () => T): T {
  const results = RUNTIME_ZONES.map((zone) => {
    process.env.TZ = zone
    return JSON.stringify(check())
  })
  expect(new Set(results).size, `differs by zone: ${results.join(" | ")}`).toBe(1)
  return JSON.parse(results[0])
}

// 7:30 pm and 11:45 pm on 5 March 2027 in Chicago (UTC-6).
const DINNER = "2027-03-06T01:30:00.000Z"
const LAST_CALL = "2027-03-06T05:45:00.000Z"
const COFFEE = "2027-03-05T15:00:00.000Z"

describe("a stop's time is the same for everyone", () => {
  it("stores the typed time on the trip's clock, not the device's", () => {
    expect(everywhere(() => stopStartTime("2027-03-05", "19:30", CHICAGO))).toBe(DINNER)
    expect(everywhere(() => stopStartTime("2027-03-05", "7:30 PM", CHICAGO))).toBe(DINNER)
    // Summer time there is UTC-5.
    expect(everywhere(() => stopStartTime("2027-07-05", "19:30", CHICAGO))).toBe("2027-07-06T00:30:00.000Z")
  })

  it("shows the trip's own time in every zone", () => {
    expect(everywhere(() => formatStopTime(DINNER, CHICAGO))).toBe("7:30 PM")
    expect(everywhere(() => formatStopTime(COFFEE, CHICAGO))).toBe("9:00 AM")
    expect(everywhere(() => formatStopTime(LAST_CALL, CHICAGO))).toBe("11:45 PM")
    expect(everywhere(() => formatStopTime("2027-03-05T06:05:00.000Z", CHICAGO))).toBe("12:05 AM")
    expect(everywhere(() => formatStopTime("2027-03-05T18:00:00.000Z", CHICAGO))).toBe("12:00 PM")
    expect(everywhere(() => stopTimeInputValue(DINNER, CHICAGO))).toBe("19:30")
  })

  it("what is typed is what comes back, in any trip zone and from any device", () => {
    for (const zone of [CHICAGO, "Europe/Paris", "Asia/Kolkata", "Australia/Sydney"]) {
      for (const time of ["00:00", "07:05", "12:00", "19:30", "23:59"]) {
        expect(everywhere(() => stopTimeInputValue(stopStartTime("2027-03-05", time, zone), zone))).toBe(time)
        expect(everywhere(() => stopDay(stopStartTime("2027-03-05", time, zone), zone))).toBe("2027-03-05")
      }
    }
  })

  it("keeps a late stop on the trip's day for a viewer hours ahead", () => {
    const days = everywhere(() =>
      groupStopsByDay(
        [
          { title: "coffee", start_time: COFFEE, order_index: 0 },
          { title: "last call", start_time: LAST_CALL, order_index: 1 },
          { title: "brunch", start_time: "2027-03-06T17:00:00.000Z", order_index: 2 },
        ],
        CHICAGO,
      ).map((d) => ({ day: d.date ? [d.date.getFullYear(), d.date.getMonth() + 1, d.date.getDate()] : null, stops: d.stops.map((s) => s.title) })),
    )
    expect(days).toEqual([
      { day: [2027, 3, 5], stops: ["coffee", "last call"] },
      { day: [2027, 3, 6], stops: ["brunch"] },
    ])
  })

  const row = {
    id: "3a365c3d-0824-4b88-9b1b-04b5043a848e",
    slug: "austin",
    title: "austin weekend",
    kind: "trip",
    location: "Austin, TX",
    start_date: "2027-03-05",
    end_date: "2027-03-06",
    date_tbd: false,
    user_id: "u1",
    share_precise_location: true,
    timezone: CHICAGO,
  }
  const stops = [
    { id: "a", title: "coffee", start_time: COFFEE, order_index: 0, day: "Day 1" },
    { id: "b", title: "dinner", start_time: DINNER, order_index: 1, day: "Day 1" },
    { id: "c", title: "last call", start_time: LAST_CALL, order_index: 2, day: "Day 1" },
    { id: "d", title: "brunch", start_time: "2027-03-06T17:00:00.000Z", order_index: 3, day: "Day 2" },
  ]

  it("the trip page is the same on the server and in every browser", () => {
    const days = everywhere(() => buildTripDays(stops, true, row.start_date, tripTimeZone(row)).map((d) => ({ day: d.day, date: d.date, times: d.activities.map((a: any) => a.time) })))
    expect(days).toEqual([
      { day: 1, date: "Fri Mar 05 2027", times: ["9:00 AM", "7:30 PM", "11:45 PM"] },
      { day: 2, date: "Sat Mar 06 2027", times: ["11:00 AM"] },
    ])
    // What the server puts in the first HTML is the same thing.
    const first = everywhere(() => toPublicTripPage(row, stops).days.map((d: any) => d.activities.map((a: any) => a.time)))
    expect(first).toEqual([["9:00 AM", "7:30 PM", "11:45 PM"], ["11:00 AM"]])
  })

  it("printed cards carry the trip's own times", () => {
    const times = everywhere(() => buildCards(row, stops).map((card) => card.stops.map((s) => s.time)))
    expect(times).toEqual([["9:00 am", "7:30 pm", "11:45 pm"], ["11:00 am"]])
  })

  it("opening a trip to edit shows the trip's times, and saving untouched changes none of them", () => {
    const saved = everywhere(() => {
      const draft = draftFromTrip(row, stops)
      const changes = tripChanges(draft, stops.map((s) => s.id), { makePublic: false, tripTimeZone: row.timezone, viewerTimeZone: "Asia/Tokyo" })
      return {
        shown: draft.days.map((d) => d.stops.map((s) => s.time)),
        written: [...changes.update.map((u) => u.values.start_time), ...changes.insert.map((v) => v.start_time)],
        zone: changes.trip.timezone ?? null,
      }
    })
    expect(saved.shown).toEqual([["09:00", "19:30", "23:45"], ["11:00"]])
    // An organiser editing from Tokyo does not move the trip to Tokyo time.
    expect(saved.written).toEqual([COFFEE, DINNER, LAST_CALL, "2027-03-06T17:00:00.000Z"])
    expect(saved.zone).toBeNull()
  })

  it("a trip from before zones were saved gets one the first time it is edited", () => {
    const old = { ...row, timezone: null }
    expect(tripTimeZone(old)).toBe(DEFAULT_TIMEZONE)
    const draft = draftFromTrip(old, stops)
    const changes = tripChanges(draft, stops.map((s) => s.id), { makePublic: false, tripTimeZone: null, viewerTimeZone: CHICAGO })
    expect(changes.trip.timezone).toBe(CHICAGO)
  })
})
