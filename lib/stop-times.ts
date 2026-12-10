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
  /** The calendar day the stops fall on, or null when none of them has a time. */
  date: Date | null
  /** The day the organiser put them on ("Day 2" is 2), or null when they named none. */
  number: number | null
  stops: T[]
}

/** "Day 2" → 2. Anything else names no day number. */
export function dayNumber(name?: string | null): number | null {
  const m = /^\s*day\s*(\d{1,3})\s*$/i.exec(name || "")
  const n = m ? Number(m[1]) : 0
  return n >= 1 ? n : null
}

const dayName = (stop: StopLike) => (stop.day || "").trim().toLowerCase()

/**
 * Stops grouped into days. Timed stops go under their calendar day. A stop
 * without a time has no day of its own: it joins the day the organiser named
 * for it, alongside that day's timed stops, and otherwise sits in one undated
 * group. Days come out in the organiser's numbering when every day has one,
 * otherwise in date order with the undated last.
 */
export function groupStopsByDay<T extends StopLike>(stops: T[]): StopDay<T>[] {
  const sorted = sortStops(stops)
  const place = new Map<T, number>(sorted.map((stop, i) => [stop, i]))
  const groups = new Map<string, { date: Date | null; stops: T[] }>()
  for (const stop of sorted) {
    const t = timeValue(stop)
    const date = t === null ? null : new Date(t)
    const key = date ? `d:${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : `n:${dayName(stop)}`
    if (!groups.has(key)) {
      groups.set(key, { date: date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : null, stops: [] })
    }
    groups.get(key)!.stops.push(stop)
  }

  // A named day's untimed stops belong with its timed ones, when exactly one
  // calendar day carries that name.
  for (const [key, group] of Array.from(groups)) {
    if (!key.startsWith("n:") || key === "n:") continue
    const name = key.slice(2)
    const homes = Array.from(groups.entries()).filter(([k, g]) => k.startsWith("d:") && g.stops.some((s) => dayName(s) === name))
    if (homes.length !== 1) continue
    const home = homes[0][1]
    home.stops = [...home.stops, ...group.stops].sort((a, b) => place.get(a)! - place.get(b)!)
    groups.delete(key)
  }

  const all: StopDay<T>[] = Array.from(groups.values()).map((g) => {
    const numbers = new Set(g.stops.map((s) => dayNumber(s.day)))
    const number = numbers.size === 1 ? Array.from(numbers)[0] : null
    return { date: g.date, number, stops: g.stops }
  })

  const numbered = all.every((g) => g.number !== null) && new Set(all.map((g) => g.number)).size === all.length
  if (numbered) return all.sort((a, b) => a.number! - b.number!)

  const dated = all.filter((g) => g.date).sort((a, b) => a.date!.getTime() - b.date!.getTime())
  return [...dated, ...all.filter((g) => !g.date)]
}
