import type { Metadata } from "next"
import { getCanonicalSiteUrl } from "@/lib/site-url"
import { canonicalTripUrl, getPublicTripForSharing, PREVIEW_STOPS, type SharedTrip } from "@/lib/trip-share"
import { loadPublicTripPage } from "@/lib/trip-page-server"
import { tripDayCount } from "@/lib/trip-page"
import { isIndexable, planSearchDescription, planSearchTitle, PRIVATE_PLAN_TITLE } from "@/lib/seo"

/**
 * Share metadata for a plan (Open Graph + Twitter): what its link unfurls as
 * in a group chat, and what search engines read.
 *
 * Story 105: a public plan is described in full and, when it is worth
 * finding (lib/seo.ts isIndexable), indexed. A private plan's preview says
 * "a plan on tinerary" and nothing else, and it is never indexed.
 */

/**
 * og:description for a plan that is shared but not indexed: the dates, the
 * place and the first stops, e.g. "Feb 4 – 6, 2026 · New York, NY · Airport,
 * Battery Park, Brunch". A plan with none of those says so plainly.
 */
export function tripPreviewDescription(trip: Pick<SharedTrip, "dateRange" | "location" | "stops">): string {
  const stops = (trip.stops ?? []).slice(0, PREVIEW_STOPS).join(", ")
  return [trip.dateRange, trip.location, stops].filter(Boolean).join(" · ").slice(0, 300) || "See it on Tinerary."
}

/** For anything that is not public: opened by link, never found by search. */
export const NOINDEX = { index: false, follow: false } as const

/** What a private plan, or one that can't be read, unfurls as. Nothing about it. */
function privatePlan(canonical: string): Metadata {
  return {
    title: { absolute: PRIVATE_PLAN_TITLE },
    description: PRIVATE_PLAN_TITLE,
    alternates: { canonical },
    robots: NOINDEX,
    openGraph: { title: PRIVATE_PLAN_TITLE, description: PRIVATE_PLAN_TITLE, url: canonical, siteName: "Tinerary", type: "website" },
    twitter: { card: "summary", title: PRIVATE_PLAN_TITLE, description: PRIVATE_PLAN_TITLE },
  }
}

export async function tripMetadata(id: string, knownSlug?: string | null): Promise<Metadata> {
  const origin = getCanonicalSiteUrl()
  const trip = await getPublicTripForSharing(id)
  if (!trip || !trip.listed) return privatePlan(canonicalTripUrl(id, origin, trip?.slug ?? knownSlug))

  const canonical = canonicalTripUrl(id, origin, trip.slug)
  // The public view, as the page itself draws it (cached for this request).
  const page = await loadPublicTripPage(id)
  const days = page ? (tripDayCount(page.start_date, page.end_date) ?? (page.days.length > 1 ? page.days.length : null)) : null
  const isTrip = page?.isTrip ?? true
  const stopNames = page ? page.days.flatMap((d) => d.activities.map((s) => (s.title ?? "").trim())).filter(Boolean) : (trip.stops ?? [])
  const indexable = isIndexable({ title: trip.title, location: trip.location, stopCount: stopNames.length, listed: true })

  const title = indexable ? planSearchTitle({ title: trip.title, isTrip, days, location: trip.location }) : trip.title
  // In a group chat the preview says when, where and the first stops (dates
  // and an event's time included); search engines get one sentence.
  const preview = tripPreviewDescription(trip)
  const description = indexable
    ? `${planSearchDescription({ isTrip, days, location: trip.location, stops: stopNames })} ${isTrip ? "steal this trip" : "steal this night out"} on tinerary.`
    : preview

  // The cover if there is one, otherwise a generated card on the brand gradient.
  const alt = trip.location ? `${trip.title}, ${trip.location}` : trip.title
  const image = trip.imageUrl
    ? { url: trip.imageUrl, alt }
    : { url: `${origin}/api/og/trip/${id}`, width: 1200, height: 630, alt }

  return {
    title,
    description,
    alternates: { canonical },
    // Shared but too thin (or a test) to be worth finding: previews, not indexed.
    ...(indexable ? {} : { robots: NOINDEX }),
    openGraph: {
      title: trip.title,
      description: preview,
      url: canonical,
      siteName: "Tinerary",
      type: "article",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: trip.title,
      description: preview,
      images: [image.url],
    },
  }
}
