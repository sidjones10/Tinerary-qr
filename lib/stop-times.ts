/**
 * Stop times. A stop only has a time when someone typed one: nothing here
 * ever falls back to "now" or to midnight.
 */

import { resolveTimeZone, zonedTimeToUtc } from "@/lib/timezone"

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
 * A time the way people type one: "7", "7pm", "7 p.m.", "7:30", "7.30pm",
 * "19:30", "730 pm", "1930", "noon", "midnight". A bare number with no am or
 * pm is read on the 24-hour clock ("7" is 7:00 am, "19" is 7:00 pm); the box
 * then shows "7:00 am", so what was understood is on screen to correct.
 * Null for anything that isn't clearly one time.
 */
export function parseTypedTime(value?: string | null): { hours: number; minutes: number } | null {
  const text = (value ?? "").trim().toLowerCase()
  if (!text) return null
  if (text === "noon") return { hours: 12, minutes: 0 }
  if (text === "midnight") return { hours: 0, minutes: 0 }
  const match = /^(\d{1,2})(?:[:.](\d{2})|(\d{2}))?\s*(?:(a|p)\.?\s*(?:m\.?)?)?$/.exec(text)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2] ?? match[3] ?? 0)
  const meridiem = match[4]
  if (minutes > 59) return null
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
    if (meridiem === "p" && hours !== 12) hours += 12
    if (meridiem === "a" && hours === 12) hours = 0
  } else if (hours > 23) {
    return null
  }
  return { hours, minutes }
}

/**
 * What the editor keeps for a typed time: "19:30" when it can be read, ""
 * when the box is empty, and otherwise exactly what was typed, so nothing
 * typed is ever cleared without a word.
 */
export function typedTimeValue(typed: string): string {
  if (!typed.trim()) return ""
  const at = parseTypedTime(typed)
  return at ? `${String(at.hours).padStart(2, "0")}:${String(at.minutes).padStart(2, "0")}` : typed
}

/** A kept time as the page writes it ("7:30 pm"); one that can't be read, exactly as typed. */
export function typedTimeText(kept: string): string {
  const at = parseTypedTime(kept)
  return at ? clockText(at.hours, at.minutes) : kept
}

/**
 * A stop's time is a wall-clock time where the trip is: "7:30 pm" means
 * 7:30 pm there, for every viewer. It is stored as the instant that clock
 * reads in the trip's own time zone, and read back in that same zone. The
 * zone of whoever is looking, or of the machine running this code, never
 * comes into it, so the server and every browser show the same thing.
 */

/** The trip's time zone: the one saved on it, or the app default for rows from before it was saved. */
export function tripTimeZone(trip?: { timezone?: string | null } | null): string {
  return resolveTimeZone(trip?.timezone)
}

/**
 * The instant to store for a stop: the trip's day at the typed time, on the
 * trip's own clock. Null when there is no time, or no day to put it on.
 */
export function stopStartTime(tripDate: string | null | undefined, time: string | null | undefined, timeZone: string): string | null {
  const clock = parseClockTime(time)
  const day = tripDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(tripDate) : null
  if (!clock || !day) return null
  const instant = zonedTimeToUtc(day[0], `${clock.hours}:${String(clock.minutes).padStart(2, "0")}`, resolveTimeZone(timeZone))
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString()
}

interface ZonedParts {
  year: number
  month: number
  day: number
  hours: number
  minutes: number
}

const partsFormats = new Map<string, Intl.DateTimeFormat>()

/** What the trip's clock and calendar read at `startTime`, or null when it is not a time. */
function zonedParts(startTime: string | null | undefined, timeZone: string): ZonedParts | null {
  if (!startTime) return null
  const instant = new Date(startTime)
  if (Number.isNaN(instant.getTime())) return null
  const zone = resolveTimeZone(timeZone)
  let format = partsFormats.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    partsFormats.set(zone, format)
  }
  const parts = format.formatToParts(instant)
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value)
  return { year: get("year"), month: get("month"), day: get("day"), hours: get("hour"), minutes: get("minute") }
}

/** "7:30 PM" on the trip's clock, or "" for a stop without a time. Written out by hand so every runtime gives the same text. */
export function formatStopTime(startTime: string | null | undefined, timeZone: string): string {
  const at = zonedParts(startTime, timeZone)
  if (!at) return ""
  return `${at.hours % 12 || 12}:${String(at.minutes).padStart(2, "0")} ${at.hours < 12 ? "AM" : "PM"}`
}

/** "7:30 pm": a clock time the way the page writes one. */
export function clockText(hours: number, minutes: number): string {
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`
}

/**
 * When an event starts, for its card and its link preview: "sat, feb 7 · 7:30 pm",
 * read on the trip's own clock. The time is the earliest one anyone typed; an
 * event whose stops have no times is just its day. "" without a day or a time.
 */
export function eventWhenText(startDate: string | null | undefined, stopTimes: (string | null | undefined)[], timeZone: string): string {
  const first = stopTimes
    .filter((t): t is string => Boolean(t) && !Number.isNaN(new Date(t as string).getTime()))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0]
  const at = first ? zonedParts(first, timeZone) : null
  const day = startDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate) : null
  const y = day ? Number(day[1]) : at?.year
  const m = day ? Number(day[2]) : at?.month
  const d = day ? Number(day[3]) : at?.day
  if (!y || !m || !d) return ""
  const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
  const dayText = `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`
  return at ? `${dayText} · ${clockText(at.hours, at.minutes)}` : dayText
}

/** "19:30" on the trip's clock for a time input, or "" for a stop without a time. */
export function stopTimeInputValue(startTime: string | null | undefined, timeZone: string): string {
  const at = zonedParts(startTime, timeZone)
  return at ? `${String(at.hours).padStart(2, "0")}:${String(at.minutes).padStart(2, "0")}` : ""
}

/** The calendar day ("YYYY-MM-DD") a stop falls on where the trip is, or "" without a time. */
export function stopDay(startTime: string | null | undefined, timeZone: string): string {
  const at = zonedParts(startTime, timeZone)
  return at ? `${at.year}-${String(at.month).padStart(2, "0")}-${String(at.day).padStart(2, "0")}` : ""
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
  /**
   * The calendar day the stops fall on where the trip is, or null when none
   * of them has a time. A plain date: its year, month and day are the trip's
   * own, whatever zone this code runs in.
   */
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
 * otherwise in date order with the undated last. "Calendar day" is the day
 * where the trip is: a stop at 11:45 pm stays on its own day for a viewer
 * eight hours ahead.
 */
export function groupStopsByDay<T extends StopLike>(
  stops: T[],
  timeZone: string,
  /**
   * A trip's start date ("YYYY-MM-DD"). When given, a stop the organiser put on
   * "Day N" is on the start date plus N - 1, whatever day its stored time falls
   * on: rows saved by older editors stamped every stop on the start date, or a
   * day before it, and the named day is the one the organiser chose. Story 84.
   */
  tripStart?: string | null,
): StopDay<T>[] {
  const sorted = sortStops(stops)
  const place = new Map<T, number>(sorted.map((stop, i) => [stop, i]))
  const groups = new Map<string, { date: Date | null; stops: T[] }>()
  const start = tripStart ? /^(\d{4})-(\d{2})-(\d{2})/.exec(tripStart) : null
  for (const stop of sorted) {
    const named = start ? dayNumber(stop.day) : null
    // Calendar arithmetic on the date's own parts: no time zone is involved.
    const on = named && start ? new Date(Date.UTC(Number(start[1]), Number(start[2]) - 1, Number(start[3]) + named - 1)) : null
    const zoned = on ? null : zonedParts(stop.start_time, timeZone)
    const at = on ? { year: on.getUTCFullYear(), month: on.getUTCMonth() + 1, day: on.getUTCDate() } : zoned
    const key = at ? `d:${at.year}-${at.month}-${at.day}` : `n:${dayName(stop)}`
    if (!groups.has(key)) {
      groups.set(key, { date: at ? new Date(at.year, at.month - 1, at.day) : null, stops: [] })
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
