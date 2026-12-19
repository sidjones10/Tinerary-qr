import type { TripPageTrip } from "@/components/trip-page/trip-page-view"
import { tripDayCount } from "@/lib/trip-page"
import { isIndexable, jsonLdText, planJsonLd, planSearchDescription } from "@/lib/seo"

/**
 * Story 105: a public plan's trip and its stops, in order, for search
 * engines. Built from the public view only (`initial` from
 * loadPublicTripPage), so a street address or a note never gets in.
 */
export function PlanStructuredData({ trip, url }: { trip: TripPageTrip; url: string }) {
  const stops = trip.days.flatMap((d) => d.activities).filter((s) => (s.title ?? "").trim())
  if (!trip.listed || !isIndexable({ title: trip.title, location: trip.location ?? null, stopCount: stops.length, listed: true })) return null
  const days = tripDayCount(trip.start_date, trip.end_date) ?? (trip.days.length > 1 ? trip.days.length : null)
  const description = planSearchDescription({ isTrip: trip.isTrip, days, location: trip.location ?? null, stops: stops.map((s) => s.title) })
  const data = planJsonLd({
    url,
    title: trip.title,
    description,
    location: trip.location ?? null,
    stops: stops.map((s) => ({ name: s.title.trim(), area: s.location ?? null })),
  })
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
}
