import type { Metadata } from "next"
import { DiscoverPage } from "@/components/discover/discover-page"
import { MIN_PLACE_PLANS, placePages, placePath } from "@/lib/seo"
import { fetchIndexCandidates } from "@/lib/seo-data"

const TITLE = "discover trips and nights out"
// Not the band's line under the heading: a copy of it let Google quote the page instead.
const DESCRIPTION =
  "trips and nights out real people actually planned, stop by stop. find one you like, steal this trip, make it yours and add your people. free on tinerary."

interface PageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Story 105: one address for what discover shows. The feed is /discover
 * whatever its view; place mode (?place=) is the place's own page once that
 * page can be found.
 */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const raw = (await searchParams)?.place
  const place = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase() || null
  let canonical = "/discover"
  if (place) {
    const pages = placePages(await fetchIndexCandidates().catch(() => []), MIN_PLACE_PLANS)
    if (pages.some((p) => p.slug === place)) canonical = placePath(place)
  }
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical },
    openGraph: { title: TITLE, description: DESCRIPTION, url: canonical, siteName: "Tinerary", type: "website" },
    twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  }
}

export default function Page() {
  return <DiscoverPage />
}
