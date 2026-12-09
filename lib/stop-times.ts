/**
 * Stop times. A stop only has a time when someone typed one: nothing here
 * ever falls back to "now" or to midnight.
 */

/** Parse "19:30", "7:30 PM" or "7:30pm" into hours and minutes. */
export function parseClockTime(value?: string | null): { hours: number; minutes: number } | null {
  if (!value) return null
  const match = /^\s*(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(value)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2])
  const meridiem = match[3]?.toLowerCase()
  if (meridiem === "pm" && hours !== 12) hours += 12
  if (meridiem === "am" && hours === 12) hours = 0
  if (hours > 23 || minutes > 59) return null
  return { hours, minutes }
}

/**
 * The instant to store for a stop: the trip's day at the typed time, in the
 * organiser's own clock. Null when there is no time, or no day to put it on.
 */
export function stopStartTime(tripDate?: string | null, time?: string | null): string | null {
  const clock = parseClockTime(time)
  const day = tripDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(tripDate) : null
  if (!clock || !day) return null
  const instant = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), clock.hours, clock.minutes, 0, 0)
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString()
}

/** "7:30 PM", or "" for a stop without a time. */
export function formatStopTime(startTime?: string | null): string {
  if (!startTime) return ""
  const instant = new Date(startTime)
  if (Number.isNaN(instant.getTime())) return ""
  return instant.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
}

/** "19:30" for a time input, or "" for a stop without a time. */
export function stopTimeInputValue(startTime?: string | null): string {
  if (!startTime) return ""
  const instant = new Date(startTime)
  if (Number.isNaN(instant.getTime())) return ""
  return `${String(instant.getHours()).padStart(2, "0")}:${String(instant.getMinutes()).padStart(2, "0")}`
}

interface StopLike {
  start_time?: string | null
  order_index?: number | null
  day?: string | null
}

function timeValue(stop: StopLike): number | null {
  if (!stop.start_time) return null
  const t = new Date(stop.start_time).getTime()
  return Number.isNaN(t) ? null : t
}

/**
 * Stops in the order to show them. When every stop has a time that is by
 * time; as soon as one has none, the organiser's own order is the only order
 * that means anything, so that is used for all of them.
 */
export function sortStops<T extends StopLike>(stops: T[]): T[] {
  const indexed = stops.map((stop, i) => ({ stop, i }))
  const allTimed = stops.every((stop) => timeValue(stop) !== null)
  indexed.sort((a, b) => {
    if (allTimed) {
      const diff = timeValue(a.stop)! - timeValue(b.stop)!
      if (diff !== 0) return diff
    }
    const order = (a.stop.order_index ?? 0) - (b.stop.order_index ?? 0)
    return order !== 0 ? order : a.i - b.i
  })
  return indexed.map(({ stop }) => stop)
}

export interface StopDay<T> {
  /** The calendar day the stops fall on, or null when they have no time. */
  date: Date | null
  stops: T[]
}

/**
 * Stops grouped into days. Timed stops go under their calendar day, in date
 * order. Stops without a time have no day of their own: they join the day the
 * organiser named for them, and otherwise sit in one undated group.
 */
export function groupStopsByDay<T extends StopLike>(stops: T[]): StopDay<T>[] {
  const groups = new Map<string, StopDay<T>>()
  for (const stop of sortStops(stops)) {
    const t = timeValue(stop)
    const date = t === null ? null : new Date(t)
    const key = date
      ? `d:${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
      : `n:${(stop.day || "").trim().toLowerCase()}`
    if (!groups.has(key)) {
      groups.set(key, { date: date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : null, stops: [] })
    }
    groups.get(key)!.stops.push(stop)
  }
  const all = Array.from(groups.values())
  const dated = all.filter((g) => g.date).sort((a, b) => a.date!.getTime() - b.date!.getTime())
  return [...dated, ...all.filter((g) => !g.date)]
}
