// Pure timezone helpers - safe to import in client and server code.
//
// Itineraries store a calendar date (and optionally an "HH:MM" time) with no
// offset, so the same row means a different instant depending on where the
// trip is. These helpers turn that wall-clock value into a real instant using
// the IANA timezone saved on the itinerary.

/**
 * Used when an itinerary has no saved timezone (rows created before the column
 * existed). Matches `defaults.timezone` in lib/config.ts, which is not imported
 * here so this module stays free of environment validation.
 */
export const DEFAULT_TIMEZONE = "America/Los_Angeles"

export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || !timeZone) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

/** The saved timezone if it is usable, otherwise the app default. */
export function resolveTimeZone(timeZone: unknown): string {
  return isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE
}

/** The IANA timezone of the current runtime (the user's, when called in the browser). */
export function getLocalTimeZone(): string | null {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return isValidTimeZone(timeZone) ? timeZone : null
  } catch {
    return null
  }
}

// Offset of `timeZone` from UTC at `instant`, in milliseconds (negative west of UTC).
function getOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant)

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value)

  const wallClockAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  )
  const instantSeconds = Math.floor(instant.getTime() / 1000) * 1000
  return wallClockAsUtc - instantSeconds
}

/**
 * The instant at which the wall clock in `timeZone` reads `dateString` at
 * `timeString`. `dateString` is "YYYY-MM-DD"; `timeString` is "HH:MM" and
 * defaults to midnight. Returns an invalid Date for unparseable input.
 */
export function zonedTimeToUtc(
  dateString: string | null | undefined,
  timeString: string | null | undefined,
  timeZone: string,
): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateString ?? "")
  if (!dateMatch) return new Date(NaN)

  const timeMatch = /^(\d{1,2}):(\d{2})/.exec(timeString ?? "")
  const hours = timeMatch ? Number(timeMatch[1]) : 0
  const minutes = timeMatch ? Number(timeMatch[2]) : 0

  const wallClockAsUtc = Date.UTC(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    hours,
    minutes,
  )

  // The offset depends on the instant we are solving for, so guess with the
  // wall clock read as UTC and correct once. The second pass settles dates
  // that sit next to a daylight-saving change.
  const firstGuess = wallClockAsUtc - getOffsetMs(new Date(wallClockAsUtc), timeZone)
  return new Date(wallClockAsUtc - getOffsetMs(new Date(firstGuess), timeZone))
}

/** The calendar date ("YYYY-MM-DD") that `instant` falls on in `timeZone`. */
export function dateInTimeZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant)

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value

  return `${get("year")}-${get("month")}-${get("day")}`
}

/** Whole calendar days from `fromDate` to `toDate` (both "YYYY-MM-DD"). NaN if either is unparseable. */
export function calendarDaysBetween(fromDate: string, toDate: string): number {
  const toUtcMidnight = (dateString: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateString)
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN
  }
  return Math.round((toUtcMidnight(toDate) - toUtcMidnight(fromDate)) / (24 * 60 * 60 * 1000))
}
