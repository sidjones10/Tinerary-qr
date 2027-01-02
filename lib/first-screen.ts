/**
 * Story 119: what opens first.
 *
 * Signed out it is the homepage. Signed in it is full-screen discover, unless
 * "open on" in settings says their next plan or home. Only opening the app
 * decides it: the "home" link always goes home. The plan itself is picked in
 * the database (my_opening, migration 148); everything here is pure, or a small
 * call around that.
 */
import { placeKey, samePlace, type PlaceKey } from "@/lib/place-key"
import { tripPath } from "@/lib/trip-link"

/** "next" is their next plan, or discover when nothing is coming up. */
export type OpenOn = "next" | "discover" | "plans"

/** For everyone who hasn't picked. */
export const OPEN_ON_DEFAULT: OpenOn = "discover"

export const OPEN_ON_CHOICES: { value: OpenOn; label: string; detail?: string }[] = [
  { value: "next", label: "whatever’s next", detail: "your plan if you have one, else discover" },
  { value: "discover", label: "discover, full screen" },
  { value: "plans", label: "my plans" },
]

export interface Opening {
  openOn: OpenOn
  plan: { id: string; slug: string | null } | null
  /** Places of the events, then of the trips, they made or answered. Newest first. */
  eventPlaces: string[]
  tripPlaces: string[]
}

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [])

/** my_opening()'s one row, or null when there is none (migration 148 isn't applied yet). */
export function toOpening(data: unknown): Opening | null {
  const row = Array.isArray(data) ? data[0] : null
  if (!row) return null
  return {
    openOn: OPEN_ON_CHOICES.find((choice) => choice.value === row.open_on)?.value ?? OPEN_ON_DEFAULT,
    plan: row.plan_id ? { id: row.plan_id, slug: row.plan_slug ?? null } : null,
    eventPlaces: texts(row.event_places),
    tripPlaces: texts(row.trip_places),
  }
}

export type FirstScreen = "homepage" | "discover" | "plan" | "my plans"

export const DISCOVER_FULL_HREF = "/discover?view=full"

/**
 * The first screen for a signed-in person, and where to go for it (null is
 * home, where they already are). `waiting` is how many plans are waiting for
 * a tap on an emailed link (story 102): home is where that is said, so it is
 * never skipped.
 */
export function chooseScreen(opening: Opening | null, waiting: number): { screen: FirstScreen; href: string | null } {
  if (!opening || waiting > 0 || opening.openOn === "plans") return { screen: "my plans", href: null }
  if (opening.openOn === "next" && opening.plan) return { screen: "plan", href: tripPath(opening.plan) }
  return { screen: "discover", href: DISCOVER_FULL_HREF }
}

const HOME_PATHS = ["/", "/dashboard"]

/**
 * Whether this page load is the app being opened. `loaded` is the address the
 * browser loaded (not where links have led since) and `how` the browser's word
 * for it. Signing in with nowhere particular to go back to counts too.
 */
export function isOpening(loaded: string, how: string): boolean {
  const url = new URL(loaded, "https://tinerary.com")
  if (url.pathname === "/auth") return HOME_PATHS.includes(url.searchParams.get("redirectTo") ?? "/")
  return HOME_PATHS.includes(url.pathname) && how === "navigate"
}

/* ------------------------------ near you ------------------------------- */

export interface HomeCity {
  key: PlaceKey
  from: "plans" | "region"
}

/**
 * The one region a city is assumed for: tinerary starts in San Antonio, so
 * someone in the US on central time with no plans yet is taken to be near it.
 */
const REGION_CITY = { country: "US", timeZone: "America/Chicago", key: { town: "san antonio", region: "texas" } }

function mostCommon(places: string[]): PlaceKey | null {
  const found: { key: PlaceKey; count: number }[] = []
  for (const place of places) {
    const key = placeKey(place)
    if (!key) continue
    const same = found.find((f) => samePlace(f.key, key))
    if (!same) found.push({ key, count: 1 })
    else {
      same.count += 1
      same.key = same.key.region ? same.key : key
    }
  }
  return found.reduce<(typeof found)[number] | null>((best, f) => (!best || f.count > best.count ? f : best), null)?.key ?? null
}

/**
 * The person's city: the most common place of the nights out they made or
 * answered, else of their trips (a trip is usually somewhere else, so it
 * counts second), else from the browser's region. Never from GPS.
 */
export function homeCity(opening: Opening | null, browser: { timeZone: string; locale: string }): HomeCity | null {
  const key = opening && (mostCommon(opening.eventPlaces) ?? mostCommon(opening.tripPlaces))
  if (key) return { key, from: "plans" }
  const country = /[-_]([A-Za-z]{2})\b/.exec(browser.locale)?.[1]?.toUpperCase()
  if (country === REGION_CITY.country && browser.timeZone === REGION_CITY.timeZone) return { key: REGION_CITY.key, from: "region" }
  return null
}

/** What settings says about "near you". */
export function nearNote(city: HomeCity | null): string {
  if (!city) return "make or answer a plan with a place, and discover opens on a plan for that city when there is one. we use the city from your plans, never your location."
  const opens = `discover opens on a plan for ${city.key.town} when there is one.`
  return city.from === "plans"
    ? `${opens} we use the city from your plans, never your location.`
    : `${opens} that’s a guess from your time zone. once you make or answer a plan we use its city, never your location.`
}

type Card = { id: string; location: string | null; author: { id: string | null } }

/** Discover's order with the best-ranked plan for their city first. Not one of their own. */
export function nearFirst<T extends Card>(cards: T[], city: PlaceKey | null, viewerId: string | null): { cards: T[]; nearId: string | null } {
  const near = city && cards.find((card) => card.author.id !== viewerId && samePlace(city, placeKey(card.location)))
  if (!near) return { cards, nearId: null }
  return { cards: [near, ...cards.filter((card) => card !== near)], nearId: near.id }
}

/* --------------------------- from the homepage --------------------------- */

/** On discover's address: opened from this featured plan on the homepage. */
export const FEATURED_PARAM = "featured"

export function featuredHref(id: string): string {
  return `${DISCOVER_FULL_HREF}&${FEATURED_PARAM}=${id}`
}

/** The homepage's featured plans are the first cards, in its order. */
export function featuredFirst<T extends { id: string }>(cards: T[], featured: string[]): T[] {
  const lead = featured.map((id) => cards.find((card) => card.id === id)).filter((card): card is T => !!card)
  return [...lead, ...cards.filter((card) => !lead.includes(card))]
}
