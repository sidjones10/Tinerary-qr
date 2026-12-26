/**
 * Trip dates are plain calendar days ("YYYY-MM-DD", no time, no zone).
 * Everything here works on the string parts so a date never shifts by a day
 * in the viewer's timezone.
 */

import { pickedTimeZone } from "@/lib/device-defaults"
import { dateInTimeZone } from "@/lib/timezone"

const DAY = /^(\d{4})-(\d{2})-(\d{2})/

function parts(value?: string | null): { y: number; m: number; d: number; key: string } | null {
  const match = value ? DAY.exec(value) : null
  if (!match) return null
  const [, y, m, d] = match
  return { y: Number(y), m: Number(m), d: Number(d), key: `${y}-${m}-${d}` }
}

function label(p: { y: number; m: number; d: number }, opts: { month?: boolean; year?: boolean }) {
  const date = new Date(Date.UTC(p.y, p.m - 1, p.d))
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    day: "numeric",
    ...(opts.month === false ? {} : { month: "short" }),
    ...(opts.year ? { year: "numeric" } : {}),
  })
}

/** True when the range can be saved: an end date, if given, is not before the start. */
export function isValidTripDateRange(start?: string | null, end?: string | null): boolean {
  const s = parts(start)
  const e = parts(end)
  if (!s || !e) return true
  return e.key >= s.key
}

export const TRIP_DATE_ORDER_ERROR = "End date cannot be before start date"

/** A trip spans more than one day. A reversed range is treated as a single day. */
export function isMultiDayTrip(start?: string | null, end?: string | null): boolean {
  const s = parts(start)
  const e = parts(end)
  return !!s && !!e && e.key > s.key
}

/**
 * The date line shown on cards and trip pages.
 *
 *   one day                  "Feb 7, 2026"
 *   same month               "Feb 4 – 6, 2026"
 *   across months            "Jan 29 – Feb 7, 2026"
 *   across years             "Dec 30, 2025 – Jan 2, 2026"
 *
 * Legacy rows whose end date is before their start are shown as the start day
 * only, never as a backwards range. Returns "" when there is no start date.
 */
export function formatTripDates(start?: string | null, end?: string | null): string {
  const s = parts(start)
  if (!s) return ""
  const e = parts(end)

  if (!e || e.key <= s.key) return label(s, { year: true })
  if (s.y !== e.y) return `${label(s, { year: true })} – ${label(e, { year: true })}`
  if (s.m !== e.m) return `${label(s, {})} – ${label(e, { year: true })}`
  return `${label(s, {})} – ${e.d}, ${e.y}`
}

/** Shown wherever a trip's dates go when none has been chosen. */
export const NO_DATE_LABEL = "no date yet"
/** The same thing on a printed card, where space is tight. */
export const PRINT_NO_DATE_LABEL = "date tbd"

/**
 * Whether a trip has a date. A trip sent without one stores no date; rows
 * from before that stored a placeholder and set `date_tbd` instead, so the
 * flag still wins over whatever date is in the row.
 */
export function hasTripDate(start?: string | null, dateTbd?: boolean | null): boolean {
  return !dateTbd && !!parts(start)
}

/** The one date line every screen shows: the dates, or "no date yet". */
export function tripDateLabel(
  start?: string | null,
  end?: string | null,
  dateTbd?: boolean | null,
  noDateLabel: string = NO_DATE_LABEL,
): string {
  if (!hasTripDate(start, dateTbd)) return noDateLabel
  return formatTripDates(start, end)
}

/**
 * Today as a calendar day ("YYYY-MM-DD") where the viewer is, not in UTC: in
 * the time zone they picked in settings, otherwise the device's own.
 */
export function localToday(now: Date = new Date()): string {
  const picked = pickedTimeZone()
  if (picked) return dateInTimeZone(now, picked)
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

export type TripStatus = "upcoming" | "ongoing" | "past"

/**
 * Where a trip sits relative to today, compared as calendar days. A trip with
 * no date has not happened yet, so it is upcoming.
 */
export function tripStatus(
  start: string | null | undefined,
  end: string | null | undefined,
  today: string = localToday(),
  dateTbd?: boolean | null,
): TripStatus {
  const s = hasTripDate(start, dateTbd) ? parts(start) : null
  if (!s) return "upcoming"
  const e = parts(end)
  const last = e && e.key > s.key ? e.key : s.key
  if (last < today) return "past"
  if (s.key <= today) return "ongoing"
  return "upcoming"
}

/**
 * Story 119: "in 6 days", "tomorrow", "today", "happening now", at the top of
 * a plan for the people on it. "" when it is over or has no date.
 */
export function daysUntil(
  start: string | null | undefined,
  end: string | null | undefined,
  today: string = localToday(),
  dateTbd?: boolean | null,
): string {
  if (!hasTripDate(start, dateTbd) || tripStatus(start, end, today, dateTbd) === "past") return ""
  const days = Math.round((Date.parse(parts(start)!.key) - Date.parse(today)) / 86_400_000)
  if (days < 0) return "happening now"
  if (days === 0) return "today"
  return days === 1 ? "tomorrow" : `in ${days} days`
}

/**
 * Whether a plan is over: its last day (the end date, or the start date when
 * it has no end) is before today, compared as calendar days. A plan with no
 * date is never over. Story 85: this is what keeps a plan off discover.
 */
export function isOver(
  start: string | null | undefined,
  end: string | null | undefined,
  dateTbd?: boolean | null,
  today: string = localToday(),
): boolean {
  return tripStatus(start, end, today, dateTbd) === "past"
}

/** A sortable number for a trip's start day; undated trips sort as `undated`. */
export function tripStartSortValue(
  start?: string | null,
  dateTbd?: boolean | null,
  undated: number = Number.POSITIVE_INFINITY,
): number {
  const s = hasTripDate(start, dateTbd) ? parts(start) : null
  return s ? Date.UTC(s.y, s.m - 1, s.d) : undated
}
