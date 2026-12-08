/**
 * Tests for timezone handling in reminders
 *
 * Tests validate:
 * - Wall-clock date/time to instant conversion, including daylight saving
 * - Calendar date lookup in a timezone
 * - Itinerary start instants in the itinerary's own timezone
 * - Cover prompt timing on the itinerary's own calendar
 * - Untimed activity detection
 */
import { describe, it, expect } from "vitest"
import {
  DEFAULT_TIMEZONE,
  calendarDaysBetween,
  dateInTimeZone,
  isValidTimeZone,
  resolveTimeZone,
  zonedTimeToUtc,
} from "../lib/timezone"
import {
  getItineraryStartTime,
  getReminderTypeForTime,
  isCoverPromptDue,
  isUntimedActivity,
} from "../lib/reminder-utils"

// ------------------------------------------------------------------
// 1. zonedTimeToUtc
// ------------------------------------------------------------------
describe("Timezone – zonedTimeToUtc", () => {
  it("reads a winter time in Chicago as UTC-6", () => {
    expect(zonedTimeToUtc("2026-12-07", "23:03", "America/Chicago").toISOString()).toBe(
      "2026-12-08T05:03:00.000Z"
    )
  })

  it("reads a summer time in Chicago as UTC-5", () => {
    expect(zonedTimeToUtc("2026-07-04", "18:30", "America/Chicago").toISOString()).toBe(
      "2026-07-04T23:30:00.000Z"
    )
  })

  it("handles zones east of UTC", () => {
    expect(zonedTimeToUtc("2026-12-07", "09:00", "Asia/Tokyo").toISOString()).toBe(
      "2026-12-07T00:00:00.000Z"
    )
  })

  it("defaults to midnight when no time is given", () => {
    expect(zonedTimeToUtc("2026-12-07", null, "America/Chicago").toISOString()).toBe(
      "2026-12-07T06:00:00.000Z"
    )
  })

  it("uses the offset in force on the day itself across a daylight-saving change", () => {
    // US clocks go forward on 2026-03-08: the evening before is still UTC-6,
    // the evening after is UTC-5.
    expect(zonedTimeToUtc("2026-03-07", "20:00", "America/Chicago").toISOString()).toBe(
      "2026-03-08T02:00:00.000Z"
    )
    expect(zonedTimeToUtc("2026-03-08", "20:00", "America/Chicago").toISOString()).toBe(
      "2026-03-09T01:00:00.000Z"
    )
  })

  it("is unchanged for UTC", () => {
    expect(zonedTimeToUtc("2026-12-07", "23:03", "UTC").toISOString()).toBe(
      "2026-12-07T23:03:00.000Z"
    )
  })

  it("returns an invalid date for a missing or malformed date", () => {
    expect(Number.isNaN(zonedTimeToUtc(null, "10:00", "UTC").getTime())).toBe(true)
    expect(Number.isNaN(zonedTimeToUtc("next tuesday", null, "UTC").getTime())).toBe(true)
  })
})

// ------------------------------------------------------------------
// 2. Timezone lookups
// ------------------------------------------------------------------
describe("Timezone – lookups", () => {
  it("gives the calendar date in the zone, not in UTC", () => {
    const lateEveningInChicago = new Date("2026-12-08T05:03:00.000Z")
    expect(dateInTimeZone(lateEveningInChicago, "America/Chicago")).toBe("2026-12-07")
    expect(dateInTimeZone(lateEveningInChicago, "UTC")).toBe("2026-12-08")
  })

  it("counts whole calendar days between two dates", () => {
    expect(calendarDaysBetween("2026-12-07", "2026-12-07")).toBe(0)
    expect(calendarDaysBetween("2026-12-07", "2026-12-08")).toBe(1)
    expect(calendarDaysBetween("2026-12-30", "2027-01-02")).toBe(3)
    expect(calendarDaysBetween("2026-12-08", "2026-12-07")).toBe(-1)
  })

  it("accepts IANA names and rejects anything else", () => {
    expect(isValidTimeZone("America/Chicago")).toBe(true)
    expect(isValidTimeZone("Not/AZone")).toBe(false)
    expect(isValidTimeZone("")).toBe(false)
    expect(isValidTimeZone(null)).toBe(false)
  })

  it("falls back to the default zone when none is usable", () => {
    expect(resolveTimeZone("Europe/Paris")).toBe("Europe/Paris")
    expect(resolveTimeZone(null)).toBe(DEFAULT_TIMEZONE)
    expect(resolveTimeZone("Not/AZone")).toBe(DEFAULT_TIMEZONE)
  })
})

// ------------------------------------------------------------------
// 3. Itinerary start instants
// ------------------------------------------------------------------
describe("Reminders – itinerary start in its own timezone", () => {
  it("a late-evening trip is 'started' at its local start, not skipped as yesterday", () => {
    const start = getItineraryStartTime("2026-12-07", "23:03", "America/Chicago")
    const oneMinuteIn = new Date("2026-12-08T05:04:00.000Z")

    expect(getReminderTypeForTime(start.getTime() - oneMinuteIn.getTime())).toBe("started")
  })

  it("the 2-hour reminder is due two hours before the local start", () => {
    const start = getItineraryStartTime("2026-12-07", "19:00", "America/Chicago")
    const twoHoursBefore = new Date("2026-12-07T23:00:00.000Z") // 5pm in Chicago

    expect(getReminderTypeForTime(start.getTime() - twoHoursBefore.getTime())).toBe("2_hours")
  })

  it("uses the default zone when the itinerary has none saved", () => {
    expect(getItineraryStartTime("2026-12-07", "12:00", null).toISOString()).toBe(
      zonedTimeToUtc("2026-12-07", "12:00", DEFAULT_TIMEZONE).toISOString()
    )
  })
})

// ------------------------------------------------------------------
// 4. Cover prompt timing
// ------------------------------------------------------------------
describe("Reminders – isCoverPromptDue", () => {
  it("is not due on the trip's last evening, even though UTC has moved to the next day", () => {
    const lastEvening = new Date("2026-12-08T05:03:00.000Z") // 11:03pm Dec 7 in Chicago
    expect(isCoverPromptDue("2026-12-07", "America/Chicago", lastEvening)).toBe(false)
  })

  it("is due on the first and second day after the trip ends", () => {
    expect(isCoverPromptDue("2026-12-07", "America/Chicago", new Date("2026-12-08T18:00:00.000Z"))).toBe(true)
    expect(isCoverPromptDue("2026-12-07", "America/Chicago", new Date("2026-12-09T18:00:00.000Z"))).toBe(true)
  })

  it("is no longer due from the third day", () => {
    expect(isCoverPromptDue("2026-12-07", "America/Chicago", new Date("2026-12-10T18:00:00.000Z"))).toBe(false)
  })

  it("is not due without an end date", () => {
    expect(isCoverPromptDue(null, "America/Chicago", new Date("2026-12-08T18:00:00.000Z"))).toBe(false)
  })
})

// ------------------------------------------------------------------
// 5. Untimed activities
// ------------------------------------------------------------------
describe("Reminders – isUntimedActivity", () => {
  it("treats an activity whose start equals its creation moment as untimed", () => {
    const savedAt = new Date("2026-12-08T05:02:39.616Z")
    expect(isUntimedActivity(new Date("2026-12-08T05:02:39.620Z"), savedAt)).toBe(true)
  })

  it("treats an activity scheduled after it was created as timed", () => {
    const savedAt = new Date("2026-12-08T05:02:39.616Z")
    expect(isUntimedActivity(new Date("2026-12-08T05:03:00.000Z"), savedAt)).toBe(false)
  })

  it("treats an activity with no creation time as timed", () => {
    expect(isUntimedActivity(new Date("2026-12-08T05:03:00.000Z"), null)).toBe(false)
  })
})
