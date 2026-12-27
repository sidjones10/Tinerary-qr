/**
 * Story 116: suggested stops, from other people's public plans for the same
 * place. No places feed and no AI: plain rules over what discover already
 * shows. The plans come in discover's own order, matched by the same place
 * rule place mode uses (lib/place-key.ts).
 */
import { placeWord, type DiscoverCardData } from "@/lib/discover"
import { placeAsRegion, placeKey, placeRegions, samePlace } from "@/lib/place-key"
import { newStop, type PlanDay, type PlanDraft } from "@/lib/start-flow"
import { findStreetAddress } from "@/lib/stop-address"
import { parseClockTime } from "@/lib/stop-times"
import { tripPath } from "@/lib/trip-link"

export const SUGGESTIONS_PER_PAGE = 3

/** A row of ranked_stops() (migration 150), or of suggested_stops() (149) before it. */
export interface SuggestedStopRow {
  plan_id: string
  title: string
  area: string | null
  day_number: number | null
  /** 0 is Sunday. */
  weekday: number | null
  /** "19:30" where the plan is. */
  clock: string | null
  /** From ranked_stops() (migration 150): popular, theirs and buzz in one number, 0 to 1. */
  score?: number
}

export interface SuggestedStop {
  key: string
  title: string
  area: string
  /** The town of the plan it is from, when the place is a whole state or country. */
  town: string
  time: string
  /** How many plans have this stop. */
  plans: number
  /** The best-ranked plan it is in. */
  from: { id: string; name: string; href: string }
  /** The day of the plan being edited it goes on, by index. */
  day: number
  /** The weekday that put it there, when that is sure enough to say. */
  because: string | null
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/** One name for the same stop typed differently: "Breakfast at Boulenc" and "boulenc". */
export function stopKey(title: string): string {
  const name = plain(title)
  return name.replace(/^(breakfast|brunch|lunch|dinner|drinks|coffee) at /, "").replace(/^the /, "") || name
}

// When and how, not where: "at opening", "at sunset", "again".
const WHEN = new Set(
  ("a an the and at in on of to by for from with over early late first last again opening closing sunrise sunset dawn dusk dark morning afternoon evening night midday noon " +
    "walk visit see explore live el la los las de del").split(" "),
)

/**
 * The same place under slightly different names: "Carara National Park" and
 * "Carara National Park at opening", "Orotina fruit stands" and "Fruit stands
 * in Orotina". Two words at least have to be left to go by, so "night market"
 * and "market" stay apart.
 */
export function sameStopKey(title: string): string {
  const key = stopKey(title)
  const words = [...new Set(key.split(" ").filter((word) => !WHEN.has(word)))]
  return words.length < 2 ? key : words.sort().join(" ")
}

const EVERYDAY = new Set(
  ("a an and at the to of on in our my for with up out off " +
    "arrive arrival home head hotel hostel motel airbnb airport flight fly drive travel pack unpack leave return check checkin checkout get ready go " +
    "eat food breakfast brunch lunch dinner supper snack snacks drinks coffee meal groceries grocery run cook " +
    "sleep nap rest relax chill free time swim pool games game party shopping hike bar crawl bars fun " +
    "day night morning afternoon evening big quick late early first last welcome farewell goodbye recovery clean town stop").split(" "),
)
const ON_THE_ROAD = /^(check ?in|check ?out|fly|flight|land|leave|leaving|arrive|arrival|back (to|in|home)|return|head home|get to|drive (to|home|back)|shuttle|travel)\b|\b(airport|airbnb|check ?in|check ?out)\b/
/** Errands with a car, a bag or a shop: "pick up the car in San José", "groceries in Oakdale". */
const ERRAND =
  /\b(pick ?up|collect|drop ?off|return) (the |your |our |a )?(rental |hire )?(car|van|truck|rv|keys?|bags?|luggage)\b|\b(car|van) (rental|hire)\b|\brental (car|van)\b|\b(then|and) the drive (back|home)\b|\bgas\b|\bgroceries\b|^(back toward|drive from|check into|bus to|sleeper bus|pack|clean up)\b/

/** "dinner", "hotel check in", "get to JFK": true of anyone's trip, and no help on yours. */
export function isEveryday(title: string): boolean {
  const name = plain(title)
  return !name || ON_THE_ROAD.test(name) || ERRAND.test(name) || name.split(" ").every((word) => EVERYDAY.has(word))
}

/** "Tlacolula Sunday market" is on a Sunday whatever date the plan has. */
export function weekdayInTitle(title: string): number | null {
  const words = plain(title).split(" ")
  const at = WEEKDAYS.findIndex((day) => words.includes(day) || words.includes(`${day}s`))
  return at < 0 ? null : at
}

type Editing = Pick<PlanDraft, "kind" | "date" | "days">

/** The first day of the plan that falls on this weekday, or null. */
function dayOn(draft: Editing, weekday: number | null): number | null {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? new Date(`${draft.date}T00:00:00Z`).getUTCDay() : NaN
  if (weekday === null || Number.isNaN(start)) return null
  const at = (weekday - start + 7) % 7
  return at < draft.days.length ? at : null
}

const named = (day: PlanDay) => day.stops.filter((stop) => stop.name.trim()).length

function emptiest(days: PlanDay[]): number {
  let best = 0
  days.forEach((day, i) => {
    if (named(day) < named(days[best])) best = i
  })
  return best
}

const minutes = (time: string | null) => {
  const clock = parseClockTime(time)
  return clock ? clock.hours * 60 + clock.minutes : null
}
/** An event's stops this close to its start are near its time. */
const NEAR_MINUTES = 120

/** The same town. "San Mateo, Costa Rica" is also "San Mateo, Alajuela, Costa Rica". */
function sameTown(a: string, b: string | null): boolean {
  const [one, other] = [placeKey(a), placeKey(b)]
  if (samePlace(one, other)) return true
  const theirs = placeRegions(b)
  return !!one && one.town === other?.town && placeRegions(a).some((region) => theirs.includes(region))
}

/** Plans in the town typed; or, when it is a state or country ("Costa Rica"), in any of its towns. */
function inPlace<T extends { location: string | null }>(cards: T[], place: string): { cards: T[]; wide: boolean } {
  const town = cards.filter((card) => sameTown(place, card.location))
  const region = placeAsRegion(place)
  if (!region) return { cards: town, wide: false }
  const towns = cards.filter((card) => placeRegions(card.location).includes(region))
  // "New York" is a town first. "Costa Rica" keeps plans that say only that too.
  return town.some((card) => placeRegions(card.location).length > 0) || !towns.length ? { cards: town, wide: false } : { cards: cards.filter((card) => town.includes(card) || towns.includes(card)), wide: true }
}

/** The public plans for this place: not the person's own, not the one being edited, in discover's order. */
export function plansForPlace(cards: DiscoverCardData[], place: string, own: { userId: string | null; planId: string | null }): DiscoverCardData[] {
  return inPlace(cards, place).cards.filter((card) => card.id !== own.planId && (!own.userId || card.author.id !== own.userId))
}

/** True when the place is a state or country, so a stop has to say which town it is in. */
export const isWide = (cards: DiscoverCardData[], place: string): boolean => inPlace(cards, place).wide

/**
 * True when no public plan is for this place, so theirs would be the first.
 * A country or state that has plans in its towns ("Mexico") is not a first.
 */
export function isFirstPlan(cards: DiscoverCardData[], place: string): boolean {
  return !!placeKey(place) && inPlace(cards, place).cards.length === 0
}

/** What suiting the plan's days (or an event's time) is worth next to the database's score. */
const SUITS = 0.1
/** Without a score, how many plans have it: the same curve stop_scores() uses. */
const byPlans = (plans: number) => (0.5 * 3 * (plans - 1)) / (3 * (plans - 1) + 4)

/**
 * What to suggest, best first. The order is the database's score (migration
 * 150: how popular a stop is, what this person likes, buzz words), nudged by
 * whether it suits this plan's days or an event's time; ties go to the stop in
 * more plans, then discover's order. Suiting never hides a stop. Stops already
 * in the plan are left out.
 */
export function suggestStops(plans: DiscoverCardData[], rows: SuggestedStopRow[], draft: Editing, wide = false): SuggestedStop[] {
  const rank = new Map(plans.map((plan, i) => [plan.id, i]))
  const have = new Set(draft.days.flatMap((day) => day.stops.map((stop) => sameStopKey(stop.name))).filter(Boolean))
  const groups = new Map<string, SuggestedStopRow[]>()
  for (const row of rows) {
    if (!rank.has(row.plan_id) || isEveryday(row.title) || findStreetAddress(row.title)) continue
    const key = sameStopKey(row.title)
    if (have.has(key)) continue
    const same = groups.get(key) ?? []
    // Twice in one plan is still one plan.
    if (!same.some((other) => other.plan_id === row.plan_id)) groups.set(key, [...same, row])
  }

  const isTrip = draft.kind === "trip"
  const starts = draft.days
    .flatMap((day) => day.stops.map((stop) => minutes(stop.time)))
    .filter((at): at is number => at !== null)
  const eventAt = !isTrip && starts.length ? Math.min(...starts) : null
  const nearEvent = (row: SuggestedStopRow) => {
    const at = minutes(row.clock)
    return eventAt !== null && at !== null && Math.abs(at - eventAt) <= NEAR_MINUTES
  }

  const list = [...groups.values()].map((found) => {
    const byRank = [...found].sort((a, b) => rank.get(a.plan_id)! - rank.get(b.plan_id)!)
    const lead = byRank[0]
    const said = weekdayInTitle(lead.title)
    const weekdayOf = (row: SuggestedStopRow) => said ?? row.weekday
    const fits = byRank.find((row) => dayOn(draft, weekdayOf(row)) !== null)
    const day = fits ? dayOn(draft, weekdayOf(fits)) : null
    const near = byRank.find(nearEvent)
    const plan = plans[rank.get(lead.plan_id)!]
    const town = wide && placeAsRegion(plan.location) === null ? placeWord(plan.location) : ""
    const wrongDay = said !== null && !!draft.date && day === null
    const suits = isTrip ? (day !== null ? 1 : wrongDay ? -1 : 0) : (near ? 1 : 0) - (wrongDay ? 1 : 0)
    // Said out loud only when the name says it, or every plan agrees.
    const sure = said !== null || (byRank.length > 1 && byRank.every((row) => row.weekday !== null && row.weekday === lead.weekday))
    const theirDay = lead.day_number !== null && lead.day_number <= draft.days.length ? lead.day_number - 1 : null
    const stop: SuggestedStop = {
      key: stopKey(lead.title),
      title: lead.title,
      area: lead.area || town,
      town,
      time: (near ?? fits ?? lead).clock ?? "",
      plans: byRank.length,
      from: { id: plan.id, name: plan.author.name, href: tripPath(plan) },
      day: isTrip ? (day ?? theirDay ?? emptiest(draft.days)) : 0,
      because: isTrip && sure && day !== null ? WEEKDAYS[weekdayOf(fits!)!] : null,
    }
    const scored = found.map((row) => row.score).filter((score): score is number => typeof score === "number")
    // The database scores each name on its own, so people who typed it differently are counted here.
    const people = new Set(found.map((row) => plans[rank.get(row.plan_id)!].author.id)).size
    const points = (scored.length ? Math.max(...scored, byPlans(people)) : byPlans(found.length)) + suits * SUITS
    return { stop, points, order: rank.get(lead.plan_id)! }
  })
  // Sorting keeps the order within a plan, which is its maker's own.
  return list.sort((a, b) => b.points - a.points || b.stop.plans - a.stop.plans || a.order - b.order).map((entry) => entry.stop)
}

/** Three at a time, going round: the list never grows, and after the last comes the first. */
export function threeFrom<T>(stops: T[], start: number): T[] {
  return stops.length <= SUGGESTIONS_PER_PAGE ? stops : Array.from({ length: SUGGESTIONS_PER_PAGE }, (_, i) => stops[(start + i) % stops.length])
}

/**
 * Put a suggestion in the plan as an ordinary stop: in the day's first empty
 * slot, else before the first stop that is later in the day, else at the end.
 */
export function addSuggested(days: PlanDay[], suggestion: SuggestedStop): PlanDay[] {
  const at = Math.min(suggestion.day, days.length - 1)
  return days.map((day, index) => {
    if (index !== at) return day
    const stop = { ...newStop(suggestion.title), time: suggestion.time, address: suggestion.area, from: suggestion.from.id }
    const slot = day.stops.findIndex((s) => !s.name.trim() && !s.time && !s.address.trim() && !s.note.trim())
    if (slot >= 0) return { ...day, stops: day.stops.map((s, i) => (i === slot ? stop : s)) }
    const mine = minutes(suggestion.time)
    const later = mine === null ? -1 : day.stops.findIndex((s) => (minutes(s.time) ?? -1) > mine)
    return { ...day, stops: later < 0 ? [...day.stops, stop] : [...day.stops.slice(0, later), stop, ...day.stops.slice(later)] }
  })
}

// ── Words ───────────────────────────────────────────────────────────────────

export const suggestTitle = (place: string) => `people who planned ${placeWord(place)} added these`
export const firstPlanTitle = (place: string) => `the first ${placeWord(place)} plan on tinerary is yours.`
export const FIRST_PLAN_BODY = "make it public when you’re done and everyone after you gets your stops."
export const becauseText = (stop: SuggestedStop) => (stop.because ? `it’s a ${stop.because} thing, so it goes on day ${stop.day + 1}.` : "")
export const addedText = (stop: SuggestedStop, isTrip: boolean) => (isTrip ? `added ${stop.title} to day ${stop.day + 1}.` : `added ${stop.title}.`)
/** "tinerary picks" is a name of its own; a person's is "maya's plan". */
export const fromText = (name: string) => (name === "tinerary picks" ? name : `${name}’s plan`)
