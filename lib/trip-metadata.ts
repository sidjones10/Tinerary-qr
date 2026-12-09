import type { Metadata } from "next"
import { getSiteUrl } from "@/lib/site-url"
import { canonicalTripUrl, getPublicTripForSharing } from "@/lib/trip-share"

/**
 * Share metadata for a trip (Open Graph + Twitter): what its link unfurls as
 * in a group chat. The title, the place and dates, and the cover image.
 *
 * Only public trips are described. A private one falls back to the generic
 * site card rather than leaking its title into a link preview.
 */
export async function tripMetadata(id: string, knownSlug?: string | null): Promise<Metadata> {
  const trip = await getPublicTripForSharing(id)
  if (!trip) {
    // Private, missing, or unreadable: fall back to the site-wide card.
    return { alternates: { canonical: canonicalTripUrl(id, getSiteUrl(), knownSlug) } }
  }

  const canonical = canonicalTripUrl(id, getSiteUrl(), trip.slug)

  // Place and dates always lead; the trip's own description follows if any.
  const placeAndDates = [trip.location, trip.dateRange].filter(Boolean).join(" · ")
  const description =
    [placeAndDates, trip.description].filter(Boolean).join(" — ").slice(0, 300) ||
    "See the plan on Tinerary."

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
