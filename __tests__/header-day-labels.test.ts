import { afterEach, describe, expect, it } from "vitest"
import { draftFromTrip } from "@/lib/draft-store"
import { buildCards } from "@/lib/pocket-cards"
import { stopStartTime } from "@/lib/stop-times"
import { buildTripDays } from "@/lib/trip-days"
import { dayLabel, tripPageDates } from "@/lib/trip-page"
import { toPublicTripPage } from "@/lib/trip-page-server"
import { tripTimeZone } from "@/lib/stop-times"

/**
 * Story 84: the header dates and the day labels agree.
 *
 * Live 11 Dec: /p/nyc runs feb 4–6 and its header says "wed feb 4 – fri feb 6",
 * but day 1 was labelled "tue feb 3". Its stops were saved by an older editor
 * with every stop stamped on feb 3 (the start date read as UTC midnight, then
 * shown a day early), while each stop still names the day it is on ("Day 1",
 * "Day 2", "Day 3"). A trip's day is a calendar date counted from the trip's
 * start date; it never goes through a time zone. Every check runs with the
 * viewer's machine behind the owner (Honolulu), ahead of them (Tokyo, Auckland)
 * and on the server's clock (UTC), and must give the same answer in all.
 */

const VIEWER_ZONES = ["UTC", "Pacific/Honolulu", "America/Chicago", "Asia/Tokyo", "Pacific/Auckland"]
const original = process.env.TZ
afterEach(() => {
  if (original === undefined) delete process.env.TZ
  else process.env.TZ = original
})

function everywhere<T>(check: () => T): T {
  const results = VIEWER_ZONES.map((zone) => {
    process.env.TZ = zone
    return JSON.stringify(check())
  })
  expect(new Set(results).size, `differs by viewer zone: ${results.join(" | ")}`).toBe(1)
  return JSON.parse(results[0])
}

// The live /p/nyc row as it is stored (timezone never saved, so the app default applies).
const NYC = {
  id: "6bc43d57-f290-4e00-861b-efecc316f4a7",
  slug: "nyc",
  title: "nyc",
  kind: null,
  location: "new york, ny",
  start_date: "2026-02-04",
  end_date: "2026-02-06",
  date_tbd: false,
  timezone: null,
  user_id: "u",
}
const s = (title: string, day: string, start_time: string, order_index: number) => ({
  id: title,
  title,
  day,
  start_time,
  order_index,
  location: null,
  description: null,
})
const NYC_STOPS = [
  s("Airport", "Day 1", "2026-02-03 12:00:00+00", 0),
  s("Hotel Check in", "Day 1", "2026-02-03 22:00:00+00", 1),
  s("First Fridays", "Day 1", "2026-02-04 01:00:00+00", 2),
  s("Brunch", "Day 2", "2026-02-03 16:30:00+00", 0),
  s("Concert at MSG", "Day 2", "2026-02-04 00:00:00+00", 1),
  s("Battery Park and Coffee", "Day 3", "2026-02-03 16:00:00+00", 0),
  s("Check out of Hotel", "Day 3", "2026-02-03 19:00:00+00", 1),
  s("Get to JFK", "Day 3", "2026-02-03 21:00:00+00", 2),
  s("Arrive Home", "Day 3", "2026-02-04 02:05:00+00", 3),
]

describe("story 84: the header dates and the day labels agree", () => {
  it("the trip page labels each day from the trip's start date, not the stop's stored day", () => {
    const shown = everywhere(() => {
      const page = toPublicTripPage(NYC, NYC_STOPS)
      return {
        header: tripPageDates(page.start_date, page.end_date, new Date("2026-12-11T12:00:00Z")),
        days: page.days.map((d) => ({ day: d.day, label: dayLabel(d.date), stops: d.activities.map((a) => a.title) })),
      }
    })
    expect(shown.header).toBe("wed feb 4 – fri feb 6")
    expect(shown.days).toEqual([
      { day: 1, label: "wed feb 4", stops: ["Airport", "Hotel Check in", "First Fridays"] },
      { day: 2, label: "thu feb 5", stops: ["Brunch", "Concert at MSG"] },
      { day: 3, label: "fri feb 6", stops: ["Battery Park and Coffee", "Check out of Hotel", "Get to JFK", "Arrive Home"] },
    ])
  })

  it("the first day label is the header's first date for a trip whose stops are stamped correctly", () => {
    const zone = "America/New_York"
    const trip = { ...NYC, timezone: zone, start_date: "2027-03-05", end_date: "2027-03-07" }
    const stops = [
      s("late dinner", "Day 1", stopStartTime("2027-03-05", "23:45", zone)!, 0),
      s("bagels", "Day 2", stopStartTime("2027-03-06", "00:30", zone)!, 0),
      s("flight", "Day 3", stopStartTime("2027-03-07", "6:00", zone)!, 0),
    ]
    const labels = everywhere(() => buildTripDays(stops, true, trip.start_date, tripTimeZone(trip)).map((d) => dayLabel(d.date)))
    expect(labels).toEqual(["fri mar 5", "sat mar 6", "sun mar 7"])
    expect(everywhere(() => tripPageDates(trip.start_date, trip.end_date, new Date("2027-01-01T12:00:00Z")))).toBe(
      "fri mar 5 – sun mar 7",
    )
  })

  it("day labels are plain calendar dates the server can hand to any browser", () => {
    const days = everywhere(() => buildTripDays(NYC_STOPS, true, NYC.start_date, tripTimeZone(NYC)).map((d) => d.date))
    expect(days).toEqual(["2026-02-04", "2026-02-05", "2026-02-06"])
    // A label read in another zone from what the server sent is the same label.
    expect(everywhere(() => days.map((d) => dayLabel(d)))).toEqual(["wed feb 4", "thu feb 5", "fri feb 6"])
  })

  it("print cards put each day on the same date as the page", () => {
    const cards = everywhere(() => buildCards(NYC, NYC_STOPS).map((c) => ({ day: c.day, date: c.date, first: c.stops[0]?.name })))
    expect(cards).toEqual([
      { day: "day 1 of 3", date: "wed feb 4, 2026", first: "Airport" },
      { day: "day 2 of 3", date: "thu feb 5, 2026", first: "Brunch" },
      { day: "day 3 of 3", date: "fri feb 6, 2026", first: "Battery Park and Coffee" },
    ])
  })

  it("opening the trip to edit keeps each stop on the day it is named for", () => {
    const days = everywhere(() => draftFromTrip(NYC, NYC_STOPS).days.map((d) => d.stops.map((x) => x.name)))
    expect(days).toEqual([
      ["Airport", "Hotel Check in", "First Fridays"],
      ["Brunch", "Concert at MSG"],
      ["Battery Park and Coffee", "Check out of Hotel", "Get to JFK", "Arrive Home"],
    ])
  })
})
