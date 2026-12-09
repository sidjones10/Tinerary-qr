/**
 * Trip dates are plain calendar days ("YYYY-MM-DD", no time, no zone).
 * Everything here works on the string parts so a date never shifts by a day
 * in the viewer's timezone.
 */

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
