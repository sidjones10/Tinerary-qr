/**
 * The discover card: what it shows and the words on it.
 *
 * Everything here is pure, so the card says the same thing wherever it is
 * used: the discover feed, the "following" tab, and the saved and liked lists.
 */
import { shownName } from "@/lib/display-name"
import { placeForCards } from "@/lib/stop-address"
import { generalizeLocation } from "@/lib/location-utils"
import { hasTripDate, isOver, localToday } from "@/lib/trip-dates"
import { lengthLine, tripDayCount } from "@/lib/trip-page"

export type CardKind = "trip" | "event"
export type DiscoverFilter = "all" | CardKind

export interface DiscoverCardData {
  id: string
  slug: string | null
  title: string
  kind: CardKind
  startDate: string | null
  endDate: string | null
  dateTbd: boolean
  /** Already generalised when the organiser hides the exact address. */
  location: string | null
  imageUrl: string | null
  /** `profileOpen` is false when the author's profile is not open to this viewer. */
  author: { id: string | null; name: string; avatarUrl: string | null; profileOpen?: boolean }
  steals: number
  saves: number
  saved: boolean
  stopCount: number
  /** Up to three stop names, in the order the trip page shows them. */
  firstStops: string[]
  /**
   * Story 66: the photos the owner picked for discover, in order. Absent or
   * empty means the card is just the plan card.
   */
  coverMedia?: { url: string; kind: "photo" | "video"; poster?: string | null }[]
}

export const DISCOVER_FILTERS: { value: DiscoverFilter; label: string }[] = [
  { value: "all", label: "all" },
  { value: "trip", label: "trips" },
  { value: "event", label: "events" },
]

/** A row from the discover_cards() database function, made into a card. */
export function toDiscoverCard(row: any): DiscoverCardData {
  const location = typeof row.location === "string" && row.location.trim() ? row.location.trim() : null
  const stops: string[] = Array.isArray(row.first_stops) ? row.first_stops : []
  return {
    id: row.id,
    slug: row.slug ?? null,
    title: (row.title || "").trim() || "untitled",
    kind: row.kind === "trip" ? "trip" : "event",
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    dateTbd: !!row.date_tbd,
    // Story 63: a card never carries a street address.
    location: placeForCards(location && row.share_precise_location === false ? generalizeLocation(location) : location),
    imageUrl: row.image_url || null,
    author: {
      id: row.author_id ?? null,
      name: shownName({ name: row.author_name, username: row.author_username }),
      avatarUrl: row.author_avatar_url || null,
      profileOpen: row.author_profile_open !== false,
    },
    steals: Number(row.steals) || 0,
    saves: Number(row.saves) || 0,
    saved: !!row.saved,
    stopCount: Number(row.stop_count) || 0,
    firstStops: stops.map((s) => (s || "").trim()).filter(Boolean).slice(0, 3),
  }
}

export function filterCards(cards: DiscoverCardData[], filter: DiscoverFilter): DiscoverCardData[] {
  return filter === "all" ? cards : cards.filter((card) => card.kind === filter)
}

type Dated = Pick<DiscoverCardData, "startDate" | "endDate" | "dateTbd">

/**
 * The plans that are not over: ending today or later, or with no date.
 * Discover and "steal something next" show only these. Order is kept.
 */
export function stillOn<T extends Dated>(cards: T[], today: string = localToday()): T[] {
  return cards.filter((card) => !isOver(card.startDate, card.endDate, card.dateTbd, today))
}

/**
 * Every plan, with the ones still to come (or undated) first and the ones
 * that are over after them, each group in the order it came in. Discover and
 * "steal something next" use this: past plans can still be stolen.
 */
export function upcomingFirst<T extends Dated>(cards: T[], today: string = localToday()): T[] {
  const { current, past } = splitPast(cards, today)
  return [...current, ...past]
}

/** A list split into plans still to come and plans that are over. Nothing is dropped. */
export function splitPast<T extends Dated>(cards: T[], today: string = localToday()): { current: T[]; past: T[] } {
  const current: T[] = []
  const past: T[] = []
  for (const card of cards) (isOver(card.startDate, card.endDate, card.dateTbd, today) ? past : current).push(card)
  return { current, past }
}

function day(value: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "")
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

/**
 * The town from "Lisbon, Portugal": the first part, as typed. A street
 * address in front ("500 Main St, Marfa, TX") is skipped.
 */
export function placeWord(location: string | null): string {
  const parts = (location ?? "").split(",").map((part) => part.trim()).filter(Boolean)
  const town = parts.find((part) => !/^\d/.test(part)) ?? parts[0] ?? ""
  return town
}

/**
 * "may 14–18" for a trip, "sat, feb 21" for a single day, "no date yet"
 * without one. The year is added only when it is not this year.
 */
export function cardDates(card: Pick<DiscoverCardData, "startDate" | "endDate" | "dateTbd">, now: Date = new Date()): string {
  const start = hasTripDate(card.startDate, card.dateTbd) ? day(card.startDate) : null
  if (!start) return "no date yet"
  const end = day(card.endDate)
  const md = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`
  const year = (d: Date) => (d.getFullYear() === now.getFullYear() ? "" : `, ${d.getFullYear()}`)

  if (!end || end.getTime() <= start.getTime()) {
    return `${WEEKDAYS[start.getDay()].slice(0, 3)}, ${md(start)}${year(start)}`
  }
  if (start.getFullYear() !== end.getFullYear()) return `${md(start)}, ${start.getFullYear()} – ${md(end)}, ${end.getFullYear()}`
  if (start.getMonth() !== end.getMonth()) return `${md(start)} – ${md(end)}${year(end)}`
  return `${md(start)}–${end.getDate()}${year(end)}`
}

/** The line under the title: "lisbon · may 14–18". */
export function cardMeta(card: DiscoverCardData, now: Date = new Date()): string {
  return [placeWord(card.location), cardDates(card, now)].filter(Boolean).join(" · ")
}

/**
 * The big word on a cover with no photo: where a trip goes, or the day an
 * event is on. Falls back to the other one, then to the type itself.
 */
export function coverWord(card: DiscoverCardData): string {
  const place = placeWord(card.location)
  const start = hasTripDate(card.startDate, card.dateTbd) ? day(card.startDate) : null
  const weekday = start ? WEEKDAYS[start.getDay()] : ""
  return (card.kind === "trip" ? place || weekday : weekday || place) || card.kind
}

/** The small line on the cover: "5 days · 9 stops", or "3 stops" for an event. */
export function coverLine(card: DiscoverCardData): string {
  const dated = hasTripDate(card.startDate, card.dateTbd)
  return lengthLine({
    isTrip: card.kind === "trip",
    days: dated ? tripDayCount(card.startDate, card.endDate) : null,
    stops: card.stopCount,
  })
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** "58 steals · 212 saves". Empty when the trip has neither yet. */
export function countsLine(steals: number, saves: number): string {
  if (steals <= 0 && saves <= 0) return ""
  return `${count(Math.max(0, steals), "steal")} · ${count(Math.max(0, saves), "save")}`
}

/** "+6 more stops" under the first three, or "" when they are all shown. */
export function moreStopsText(stopCount: number, shown: number): string {
  const more = stopCount - shown
  return more > 0 ? `+${more} more ${more === 1 ? "stop" : "stops"}` : ""
}

/** The index the arrow keys move to; stays put at either end. */
export function moveSelection(current: number, delta: number, total: number): number {
  if (total <= 0) return -1
  if (current < 0) return 0
  return Math.min(total - 1, Math.max(0, current + delta))
}

export function emptyTitle(filter: DiscoverFilter): string {
  if (filter === "trip") return "no trips yet"
  if (filter === "event") return "no events yet"
  return "nothing to steal yet"
}

/**
 * How dark the scrim is where words sit over a cover photo (ink at this
 * opacity). Both keep white text at WCAG AA (4.5:1) over any picture, even a
 * pure white one; see scrimContrast.
 */
export const SCRIM_TOP = 0.68
export const SCRIM_BOTTOM = 0.8

const INK = [31, 20, 32]
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Contrast of white text on the scrim over the worst case, a white photo. */
export function scrimContrast(alpha: number): number {
  const under = INK.map((v) => 255 * (1 - alpha) + v * alpha)
  return 1.05 / (luminance(under) + 0.05)
}
