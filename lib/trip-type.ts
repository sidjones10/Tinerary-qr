import { isMultiDayTrip, tripDateLabel } from "@/lib/trip-dates"

/**
 * Trip or plan, decided in one place so every card and page agrees.
 *
 * A trip is "going somewhere"; an event is "staying in town" (the start flow
 * keeps "plan" only as its internal name). Itineraries made in the start flow carry the
 * organiser's choice in `kind`. Older ones have none, so they fall back to the
 * original rule: more than one day is a trip.
 */
export type StoredKind = "trip" | "event"

export function isTripKind(kind: string | null | undefined, start?: string | null, end?: string | null): boolean {
  if (kind === "trip") return true
  if (kind === "event") return false
  return isMultiDayTrip(start, end)
}

/** The word for one of these in a sentence: "trip" or "event". Never "itinerary". */
export function tripNoun(isTrip: boolean): "trip" | "event" {
  return isTrip ? "trip" : "event"
}

/** The label shown to people. Lowercased by the brand styles where needed. */
export function tripTypeLabel(isTrip: boolean): "Trip" | "Event" {
  return isTrip ? "Trip" : "Event"
}

/** The date line every card and page shows: the dates, or "no date yet". */
export function tripDateLine(start?: string | null, end?: string | null, dateTbd?: boolean | null): string {
  return tripDateLabel(start, end, dateTbd)
}
