import { describe, it, expect } from "vitest"
import { formatTripDates, isMultiDayTrip, isValidTripDateRange } from "@/lib/trip-dates"

describe("formatTripDates", () => {
  it("formats a single day", () => {
    expect(formatTripDates("2026-02-07", "2026-02-07")).toBe("Feb 7, 2026")
    expect(formatTripDates("2026-02-07", null)).toBe("Feb 7, 2026")
  })

  it("formats a range inside one month", () => {
    expect(formatTripDates("2026-02-04", "2026-02-06")).toBe("Feb 4 – 6, 2026")
  })

  it("formats a range across months and years", () => {
    expect(formatTripDates("2026-01-29", "2026-02-07")).toBe("Jan 29 – Feb 7, 2026")
    expect(formatTripDates("2025-12-30", "2026-01-02")).toBe("Dec 30, 2025 – Jan 2, 2026")
  })

  it("never shows a backwards range (the 'Feb 7 - Jan 29, 2026' card)", () => {
    expect(formatTripDates("2026-02-07", "2026-01-29")).toBe("Feb 7, 2026")
  })

  it("ignores a time portion and does not shift the day", () => {
    expect(formatTripDates("2026-03-01T00:00:00+00:00", "2026-03-01")).toBe("Mar 1, 2026")
  })

  it("returns an empty string without a usable start date", () => {
    expect(formatTripDates(null, "2026-02-07")).toBe("")
    expect(formatTripDates("soon", null)).toBe("")
  })
})

describe("isValidTripDateRange", () => {
  it("accepts same-day and forward ranges", () => {
    expect(isValidTripDateRange("2026-02-07", "2026-02-07")).toBe(true)
    expect(isValidTripDateRange("2026-02-07", "2026-02-09")).toBe(true)
  })

  it("rejects an end date before the start date", () => {
    expect(isValidTripDateRange("2026-02-07", "2026-01-29")).toBe(false)
  })

  it("has nothing to reject when either date is missing", () => {
    expect(isValidTripDateRange("2026-02-07", null)).toBe(true)
    expect(isValidTripDateRange(undefined, "2026-01-29")).toBe(true)
  })
})

describe("isMultiDayTrip", () => {
  it("is true only for a forward range", () => {
    expect(isMultiDayTrip("2026-02-04", "2026-02-06")).toBe(true)
    expect(isMultiDayTrip("2026-02-07", "2026-02-07")).toBe(false)
    expect(isMultiDayTrip("2026-02-07", "2026-01-29")).toBe(false)
  })
})
