/**
 * Explore: where you look for something specific. Search, the six
 * interests, and the places people have shared trips for.
 *
 * Everything here is pure. The page reads the shared trips once
 * (lib/explore-data.ts) and these functions decide what matches.
 */
import { generalizeLocation } from "@/lib/location-utils"
import { placeForCards } from "@/lib/stop-address"
import { isOver, localToday } from "@/lib/trip-dates"

/** One shared trip or event, cut down to what explore matches on. */
export interface ExploreTrip {
  id: string
  title: string
  kind: "trip" | "event"
  /** As the card shows it: generalised when the organiser hides the exact address. */
  location: string | null
  stops: string[]
  /** Categories stored on the trip, if any. */
  categories: string[]
  /** The plan's last day is before today. It still shows, after the rest. */
  over?: boolean
}

export interface Interest {
  slug: string
  label: string
  /** The category names older trips were saved with. */
  tags: string[]
  /** Whole words in a title or stop name that put a trip here. */
  words: string[]
}

/** The six, in the order they are shown. No emoji: the label is the label. */
export const INTERESTS: Interest[] = [
  {
    slug: "outdoors",
    label: "outdoor & adventure",
    tags: ["outdoor & adventure", "outdoor", "outdoors", "adventure", "nature"],
    words: ["hike", "hiking", "trail", "camp", "camping", "park", "beach", "lake", "river", "kayak", "canyon", "mountain", "ski", "surf", "climb", "sunrise", "sunset", "stargazing", "swim", "float", "outdoor", "outdoors"],
  },
  {
    slug: "food-drink",
    label: "food & drink",
    tags: ["food & drink", "food", "drink", "dining", "restaurant"],
    words: ["dinner", "lunch", "brunch", "breakfast", "taco", "tacos", "pizza", "bbq", "barbecue", "coffee", "cafe", "café", "bar", "bars", "brewery", "winery", "wine", "cocktail", "cocktails", "drinks", "restaurant", "food", "eat", "eats", "bakery", "market", "ramen", "sushi", "burger", "burgers", "beignets", "happy hour", "potluck"],
  },
  {
    slug: "music-nightlife",
    label: "music & nightlife",
    tags: ["music & nightlife", "music", "nightlife", "concert", "party"],
    words: ["concert", "show", "gig", "festival", "dj", "club", "karaoke", "jazz", "live music", "dance", "dancing", "night out", "party", "rave", "music"],
  },
  {
    slug: "arts-culture",
    label: "arts & culture",
    tags: ["arts & culture", "art", "arts", "culture", "museum"],
    words: ["museum", "gallery", "art", "theater", "theatre", "play", "opera", "ballet", "tour", "historic", "history", "cathedral", "temple", "mission", "exhibit", "exhibition", "movie", "film", "bookstore", "library"],
  },
  {
    slug: "sports-fitness",
    label: "sports & fitness",
    tags: ["sports & fitness", "sports", "sport", "fitness"],
    words: ["game", "match", "stadium", "run", "5k", "10k", "marathon", "gym", "workout", "pickleball", "tennis", "golf", "soccer", "football", "basketball", "baseball", "bike", "biking", "cycling", "bowling", "climbing gym"],
  },
  {
    slug: "wellness-spa",
    label: "wellness & spa",
    tags: ["wellness & spa", "wellness", "spa", "relaxation"],
    words: ["spa", "yoga", "massage", "sauna", "hot springs", "meditation", "retreat", "pilates", "wellness", "facial"],
  },
]

export function interestBySlug(slug: string | null | undefined): Interest | null {
  return INTERESTS.find((i) => i.slug === (slug ?? "").toLowerCase()) ?? null
}

/** Lowercase, accents kept, punctuation to spaces: "Tacos @ La Gloria!" becomes "tacos la gloria". */
export function plain(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/**
 * A row from the database, made into something to match on. The place is
 * generalised here, so a hidden street address is never searched or listed.
 */
export function toExploreTrip(row: any, stops: string[] = [], categories: string[] = []): ExploreTrip {
  const raw = typeof row.location === "string" && row.location.trim() ? row.location.trim() : null
  const kind =
    row.kind === "trip" || row.kind === "event"
      ? row.kind
      : row.start_date && row.end_date && String(row.end_date).slice(0, 10) > String(row.start_date).slice(0, 10)
        ? "trip"
        : "event"
  return {
    id: row.id,
    title: (row.title || "").trim(),
    kind,
    // Story 63: never a street address.
    location: placeForCards(raw && row.share_precise_location === false ? generalizeLocation(raw) : raw),
    stops: stops.map((s) => (s || "").trim()).filter(Boolean),
    categories: categories.map((c) => (c || "").trim().toLowerCase()).filter(Boolean),
    over: !!row.over,
  }
}

/**
 * Database rows with plans that are over after the rest, each group in the
 * order it came in, and marked so search can keep them after the rest too.
 */
export function upcomingRowsFirst<T extends { start_date?: string | null; end_date?: string | null; date_tbd?: boolean | null }>(
  rows: T[],
  today: string = localToday(),
): (T & { over: boolean })[] {
  const marked = rows.map((row) => ({ ...row, over: isOver(row.start_date, row.end_date, row.date_tbd, today) }))
  return [...marked.filter((r) => !r.over), ...marked.filter((r) => r.over)]
}

/**
 * Search by title, place and stop names. Every word typed has to be found
 * somewhere in the trip. Title matches come first, then place, then stops.
 */
export function searchTrips(trips: ExploreTrip[], query: string): ExploreTrip[] {
  const words = plain(query).split(" ").filter(Boolean)
  if (words.length === 0) return []
  const scored: { trip: ExploreTrip; score: number }[] = []
  for (const trip of trips) {
    const title = plain(trip.title)
    const place = plain(trip.location)
    const stops = plain(trip.stops.join(" "))
    const all = `${title} ${place} ${stops}`
    if (!words.every((w) => all.includes(w))) continue
    const score = words.reduce((n, w) => n + (title.includes(w) ? 3 : place.includes(w) ? 2 : 1), 0)
    scored.push({ trip, score })
  }
  // Array.sort is stable, so equal scores keep the newest-first order they came in.
  // Plans that are over come after the rest, however well they match.
  return scored.sort((a, b) => Number(!!a.trip.over) - Number(!!b.trip.over) || b.score - a.score).map((s) => s.trip)
}

function hasWord(text: string, word: string): boolean {
  return ` ${text} `.includes(` ${plain(word)} `)
}

/** A trip belongs to an interest when it was saved with that category, or its title or a stop names it. */
export function matchesInterest(trip: ExploreTrip, interest: Interest): boolean {
  if (trip.categories.some((c) => interest.tags.includes(c))) return true
  const text = plain([trip.title, ...trip.stops].join(" "))
  return interest.words.some((w) => hasWord(text, w))
}

export function interestTrips(trips: ExploreTrip[], interest: Interest): ExploreTrip[] {
  return trips.filter((trip) => matchesInterest(trip, interest))
}

/** The interests that have at least one trip, with how many. Empty ones are left out. */
export function interestsWithTrips(trips: ExploreTrip[]): { interest: Interest; count: number }[] {
  return INTERESTS.map((interest) => ({ interest, count: interestTrips(trips, interest).length })).filter((x) => x.count > 0)
}

/**
 * The town a trip is in: "New York, NY" and "500 Main St, New York" are both
 * "New York", spelled the way the trip spells it. Empty when the trip has no place.
 */
export function placeName(location: string | null): string {
  const parts = (location ?? "").split(",").map((part) => part.trim()).filter(Boolean)
  const town = parts.find((part) => !/^\d/.test(part)) ?? ""
  return town.replace(/\s+/g, " ")
}

export function placeSlug(name: string): string {
  return plain(name).replace(/ /g, "-")
}

export interface Place {
  name: string
  slug: string
  count: number
  trips: number
  events: number
}

/** Places counted from the shared trips themselves, most first. A place with nothing is not a place. */
export function popularPlaces(trips: ExploreTrip[], limit = 12): Place[] {
  const places = new Map<string, Place>()
  for (const trip of trips) {
    const name = placeName(trip.location)
    const slug = placeSlug(name)
    if (!slug) continue
    const place = places.get(slug) ?? { name, slug, count: 0, trips: 0, events: 0 }
    place.count += 1
    if (trip.kind === "trip") place.trips += 1
    else place.events += 1
    places.set(slug, place)
  }
  return [...places.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit)
}

export function placeTrips(trips: ExploreTrip[], slug: string): ExploreTrip[] {
  const wanted = (slug ?? "").toLowerCase()
  return wanted ? trips.filter((trip) => placeSlug(placeName(trip.location)) === wanted) : []
}

/** "1 trip", "3 events", "4 trips and events". */
export function countWords(trips: number, events: number): string {
  const total = trips + events
  if (events === 0) return `${total} ${total === 1 ? "trip" : "trips"}`
  if (trips === 0) return `${total} ${total === 1 ? "event" : "events"}`
  return `${total} trips and events`
}

export const EXPLORE_COPY = {
  title: "explore",
  intro: "looking for something specific? search by name, place or stop.",
  searchLabel: "search trips and events",
  searchHint: "a place, a stop, a name",
  interests: "browse by interest",
  places: "popular places",
  emptyTitle: "nothing here yet",
  emptyBody: "no one has shared one for this. make the first and your friends can steal it.",
  failedTitle: "couldn’t load explore",
  failedBody: "something went wrong on our side. check again in a moment.",
  back: "back to explore",
} as const

/** The heading over a grid of results. */
export function resultsTitle(view: { q?: string; interest?: Interest | null; place?: string }): string {
  if (view.q) return `results for “${view.q.trim()}”`
  if (view.interest) return view.interest.label
  if (view.place) return view.place.replace(/-/g, " ")
  return ""
}

// ---- deals ---------------------------------------------------------------

export interface DealLike {
  end_date: string | null
  business_name: string | null
}

/**
 * The deals that may be shown: from a real business, and not expired. A deal
 * ends at the end of its last day. Anything else never renders.
 */
export function liveDeals<T extends DealLike>(deals: T[], today: string = new Date().toISOString().slice(0, 10)): T[] {
  return deals.filter((deal) => !!deal.business_name?.trim() && !!deal.end_date && deal.end_date.slice(0, 10) >= today)
}
