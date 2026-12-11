/**
 * Pocket cards: what goes on each printed card and where the cards sit on a
 * sheet. Nothing here touches the page, so all of it can be tested.
 *
 * A card is 88 x 125 mm. Four fit on one Letter or A4 sheet with a 4 mm gap
 * between them; the coloured templates run 2 mm past the cut line so a cut
 * that lands slightly off still leaves no white edge.
 */
import { authorDisplayName } from "@/lib/author-profile"
import { printQrUrl, printShortUrl } from "@/lib/print-link"
import { formatStopTime, groupStopsByDay, tripTimeZone } from "@/lib/stop-times"
import { formatTripDates, hasTripDate, PRINT_NO_DATE_LABEL } from "@/lib/trip-dates"
import { dayLabel, firstName, tripDayCount } from "@/lib/trip-page"

/** CSS pixels in a millimetre: print is 96 px to the inch. */
export const MM = 96 / 25.4

export const CARD_MM = { w: 88, h: 125 }
export const CARD = { w: CARD_MM.w * MM, h: CARD_MM.h * MM }
/** White space between two cards on a sheet. */
export const GAP = 4 * MM
/** How far a coloured card runs past its cut line. */
export const BLEED = 2 * MM
/** The most stops one card holds. */
export const MAX_STOPS = 6

export type Paper = "letter" | "a4"
export type PerPage = 4 | 1
export type TemplateKey = "gradient" | "ink" | "wildcard"

export const PAPERS: Record<Paper, { label: string; w: number; h: number; css: string }> = {
  letter: { label: "letter", w: 816, h: 1056, css: "letter" },
  a4: { label: "a4", w: 210 * MM, h: 297 * MM, css: "A4" },
}

export const TEMPLATES: { value: TemplateKey; label: string }[] = [
  { value: "gradient", label: "gradient" },
  { value: "ink", label: "ink saver" },
  { value: "wildcard", label: "wildcard" },
]

/** Countries that print on Letter; everywhere else prints on A4. */
const LETTER_REGIONS = new Set(["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "CR", "PA", "DO", "PR"])

/** The paper someone most likely has, from their browser's language. */
export function defaultPaper(locale?: string | null): Paper {
  const region = /[-_]([A-Za-z]{2})\b/.exec(locale || "")?.[1]?.toUpperCase()
  if (!region) return "letter"
  return LETTER_REGIONS.has(region) ? "letter" : "a4"
}

export interface PocketStop {
  n: number
  name: string
  /** "9:30 am", or "" for a stop without a time. */
  time: string
}

export interface PocketCard {
  key: string
  /** Which day of the plan this card is for, counting from 0. */
  dayIndex: number
  title: string
  /** The day, the trip's dates, or "date tbd". */
  date: string
  /** "" when the plan names no place. */
  place: string
  /** "day 2 of 5", or "" for a plan that fits one day. */
  day: string
  /** `tinerary.com/p/lisbon`, as printed next to the QR code. */
  url: string
  /** What the QR code encodes. */
  qr: string
  /** "made by maya", or "" when the maker's name cannot be read. */
  by: string
  stops: PocketStop[]
}

export interface PocketTrip {
  id: string
  slug?: string | null
  title?: string | null
  start_date?: string | null
  end_date?: string | null
  date_tbd?: boolean | null
  location?: string | null
  /** The trip's own time zone: stop times print on its clock. */
  timezone?: string | null
}

export interface PocketActivity {
  title?: string | null
  start_time?: string | null
  order_index?: number | null
  day?: string | null
}

export interface PocketDay {
  /** "day 2", for the picker. */
  label: string
  stops: number
  cards: number
}

function parseDay(value?: string | null): Date | null {
  const m = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

/** "sat may 15, 2027" */
export function cardDayText(date: Date): string {
  return `${dayLabel(date)}, ${date.getFullYear()}`
}

/** "made by maya": first name only, lowercase. "" when there is no name. */
export function madeBy(owner?: { name?: string | null; username?: string | null } | null): string {
  if (!owner || (!owner.name?.trim() && !owner.username?.trim())) return ""
  const first = firstName(authorDisplayName(owner)).toLowerCase()
  return first ? `made by ${first}` : ""
}

/**
 * One card per day, and a second card for a day with more than six stops so
 * that no stop is left off the paper. A plan with no stops still gets a card.
 */
export function buildCards(
  trip: PocketTrip,
  activities: PocketActivity[],
  owner?: { name?: string | null; username?: string | null } | null,
): PocketCard[] {
  const dated = hasTripDate(trip.start_date, trip.date_tbd)
  const start = dated ? parseDay(trip.start_date) : null
  const span = dated ? tripDayCount(trip.start_date, trip.end_date) || 1 : 1
  const groups = groupStopsByDay(activities.filter((a) => (a.title || "").trim()), tripTimeZone(trip))

  // Where each day falls in the trip's own dates: "day 2 of 5" even when only
  // some days have stops. Days outside the dates fall back to counting cards.
  const offsets = groups.map((g) =>
    start && g.date ? Math.round((g.date.getTime() - start.getTime()) / 86_400_000) : start && g.number ? g.number - 1 : null,
  )
  const byCalendar = span > 1 && offsets.length > 0 && offsets.every((o) => o !== null && o >= 0 && o < span)
  const showDay = byCalendar || groups.length > 1

  const tripDates = !dated
    ? PRINT_NO_DATE_LABEL
    : span > 1
      ? formatTripDates(trip.start_date, trip.end_date).toLowerCase()
      : cardDayText(start!)

  const shared = {
    title: (trip.title || "").trim() || "untitled",
    place: (trip.location || "").trim().toLowerCase(),
    url: printShortUrl(trip),
    qr: printQrUrl(trip),
    by: madeBy(owner),
  }

  if (groups.length === 0) {
    return [{ ...shared, key: "0-0", dayIndex: 0, date: tripDates, day: "", stops: [] }]
  }

  const cards: PocketCard[] = []
  groups.forEach((group, i) => {
    const day = !showDay
      ? ""
      : byCalendar
        ? `day ${offsets[i]! + 1} of ${span}`
        : `day ${i + 1} of ${groups.length}`
    const onDay = group.date ?? (byCalendar && start ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + offsets[i]!) : null)
    const date = !dated ? PRINT_NO_DATE_LABEL : showDay && onDay ? cardDayText(onDay) : tripDates
    const stops = group.stops.map((s, n) => ({
      n: n + 1,
      name: (s.title || "").trim().toLowerCase(),
      time: formatStopTime(s.start_time, tripTimeZone(trip)).toLowerCase(),
    }))
    for (let from = 0; from < stops.length; from += MAX_STOPS) {
      cards.push({
        ...shared,
        key: `${i}-${from}`,
        dayIndex: i,
        date,
        day,
        stops: stops.slice(from, from + MAX_STOPS),
      })
    }
  })
  return cards
}

/** The days someone can choose between, in card order. */
export function cardDays(cards: PocketCard[]): PocketDay[] {
  const days: PocketDay[] = []
  for (const card of cards) {
    const day = (days[card.dayIndex] ||= {
      label: card.day ? card.day.replace(/ of \d+$/, "") : `day ${card.dayIndex + 1}`,
      stops: 0,
      cards: 0,
    })
    day.stops += card.stops.length
    day.cards += 1
  }
  return days
}

/** Cards cut into sheets of four, or of one. */
export function paginate<T>(cards: T[], perPage: PerPage): T[][] {
  const pages: T[][] = []
  for (let i = 0; i < cards.length; i += perPage) pages.push(cards.slice(i, i + perPage))
  return pages
}

/** "1 page, 4 cards" */
export function summarySentence(pages: number, cards: number): string {
  if (cards === 0) return "pick a day to print"
  return `${pages} ${pages === 1 ? "page" : "pages"}, ${cards} ${cards === 1 ? "card" : "cards"}`
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Where the cards and the cut lines go on a sheet. Cards are centred as a
 * block; each cut line is a short tick outside the cards, in line with a card
 * edge, so nothing is printed on a card itself. A sheet that is not full only
 * gets cut lines for the cards that are on it.
 */
export function sheetLayout(paper: Paper, perPage: PerPage, count: number = perPage): { slots: Rect[]; marks: Rect[] } {
  const page = PAPERS[paper]
  const cols = perPage === 4 ? 2 : 1
  const rows = perPage === 4 ? 2 : 1
  const blockW = cols * CARD.w + (cols - 1) * GAP
  const blockH = rows * CARD.h + (rows - 1) * GAP
  const x0 = (page.w - blockW) / 2
  const y0 = (page.h - blockH) / 2

  const slots: Rect[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({ x: x0 + c * (CARD.w + GAP), y: y0 + r * (CARD.h + GAP), w: CARD.w, h: CARD.h })
    }
  }

  const used = Math.max(0, Math.min(count, perPage))
  const usedCols = Math.min(cols, used)
  const usedRows = Math.ceil(used / cols)
  const usedW = usedCols * CARD.w + (usedCols - 1) * GAP
  const usedH = usedRows * CARD.h + (usedRows - 1) * GAP

  const TICK = 15
  const CLEAR = BLEED + 1.5
  const marks: Rect[] = []
  const xs = Array.from({ length: usedCols }, (_, c) => x0 + c * (CARD.w + GAP)).flatMap((x) => [x, x + CARD.w])
  const ys = Array.from({ length: usedRows }, (_, r) => y0 + r * (CARD.h + GAP)).flatMap((y) => [y, y + CARD.h])
  for (const x of xs) {
    marks.push({ x: x - 0.5, y: y0 - CLEAR - TICK, w: 1, h: TICK })
    marks.push({ x: x - 0.5, y: y0 + usedH + CLEAR, w: 1, h: TICK })
  }
  for (const y of ys) {
    marks.push({ x: x0 - CLEAR - TICK, y: y - 0.5, w: TICK, h: 1 })
    marks.push({ x: x0 + usedW + CLEAR, y: y - 0.5, w: TICK, h: 1 })
  }
  return { slots, marks }
}

/** A long title steps down in size so it still fits in three lines. */
export function titleSize(template: TemplateKey, title: string): number {
  const len = title.length
  if (template === "wildcard") return len <= 20 ? 26 : len <= 40 ? 21 : 17.5
  return len <= 20 ? 28 : len <= 40 ? 23 : 19
}

/** Stop names get smaller as the card fills up. */
export function stopNameSize(stops: number): number {
  return stops <= 3 ? 14 : stops === 4 ? 13 : 11.5
}

/** How much to shrink a sheet so it fits the space it is shown in. */
export function previewScale(available: number, paper: Paper): number {
  if (!(available > 0)) return 1
  return Math.min(1, available / PAPERS[paper].w)
}
