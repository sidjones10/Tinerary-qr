import type { Metadata } from "next"
import { getSiteUrl } from "@/lib/site-url"
import { canonicalTripUrl, getPublicTripForSharing, PREVIEW_STOPS, type SharedTrip } from "@/lib/trip-share"

/**
 * Share metadata for a trip (Open Graph + Twitter): what its link unfurls as
 * in a group chat. The title, the dates, place and first stops, and the cover
 * image (or a generated gradient card with the title).
 *
 * Only public trips are described. A private one falls back to the generic
 * site card rather than leaking its title into a link preview.
 */
/**
 * og:description: the dates, the place and the first stops, in that order,
 * e.g. "Feb 4 – 6, 2026 · New York, NY · Airport, Battery Park, Brunch".
 * A trip with none of those says so plainly.
 */
export function tripPreviewDescription(trip: Pick<SharedTrip, "dateRange" | "location" | "stops">): string {
  const stops = (trip.stops ?? []).slice(0, PREVIEW_STOPS).join(", ")
  return [trip.dateRange, trip.location, stops].filter(Boolean).join(" · ").slice(0, 300) || "See it on Tinerary."
}

export async function tripMetadata(id: string, knownSlug?: string | null): Promise<Metadata> {
  const trip = await getPublicTripForSharing(id)
  if (!trip) {
    // Private, missing, or unreadable: fall back to the site-wide card.
    return { alternates: { canonical: canonicalTripUrl(id, getSiteUrl(), knownSlug) } }
  }

  const canonical = canonicalTripUrl(id, getSiteUrl(), trip.slug)

  const description = tripPreviewDescription(trip)

  // The cover if there is one, otherwise a generated card on the brand gradient.
  const image = trip.imageUrl
    ? { url: trip.imageUrl, alt: trip.title }
    : { url: `${getSiteUrl()}/api/og/trip/${id}`, width: 1200, height: 630, alt: trip.title }

  return {
    title: trip.title,
    description,
    alternates: { canonical },
    openGraph: {
      title: trip.title,
      description,
      url: canonical,
      siteName: "Tinerary",
      type: "article",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: trip.title,
      description,
      images: [image.url],
    },
  }
}
