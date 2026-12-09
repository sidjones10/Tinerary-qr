import { formatTripDates, isMultiDayTrip } from "@/lib/trip-dates"

/**
 * Trip or plan, decided in one place so every card and page agrees.
 *
 * A trip is "going somewhere"; an event is "staying in town" (the start flow
 * calls it a plan while it is being made). Itineraries made in the start flow carry the
 * organiser's choice in `kind`. Older ones have none, so they fall back to the
 * original rule: more than one day is a trip.
 */
export type StoredKind = "trip" | "event"

export function isTripKind(kind: string | null | undefined, start?: string | null, end?: string | null): boolean {
  if (kind === "trip") return true
  if (kind === "event") return false
  return isMultiDayTrip(start, end)
}

/** The label shown to people. Lowercased by the brand styles where needed. */
export function tripTypeLabel(isTrip: boolean): "Trip" | "Event" {
  return isTrip ? "Trip" : "Event"
}

export const DATE_TBD_LABEL = "Date to be decided"

/** The date line, or the "not decided" line when the organiser sent it undated. */
export function tripDateLine(start?: string | null, end?: string | null, dateTbd?: boolean | null): string {
  if (dateTbd) return DATE_TBD_LABEL
  return formatTripDates(start, end)
}
