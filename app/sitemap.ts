import type { MetadataRoute } from "next"
import { getCanonicalSiteUrl } from "@/lib/site-url"
import { tripUrl } from "@/lib/trip-link"
import { indexablePlans, placePages, placePath } from "@/lib/seo"
import { fetchIndexCandidates } from "@/lib/seo-data"

/** Re-generate at most hourly; the list of plans changes slowly. */
export const revalidate = 3600

type Freq = MetadataRoute.Sitemap[number]["changeFrequency"]

/**
 * Story 105: only what should be found. journal and press come back once
 * they have content; pricing, browse and search are left out.
 */
const STATIC_ROUTES: { path: string; priority: number; changeFrequency: Freq }[] = [
  { path: "/", priority: 1.0, changeFrequency: "daily" },
  { path: "/discover", priority: 0.9, changeFrequency: "daily" },
  { path: "/explore", priority: 0.8, changeFrequency: "daily" },
  { path: "/places", priority: 0.7, changeFrequency: "weekly" },
  { path: "/waitlist", priority: 0.6, changeFrequency: "monthly" },
  { path: "/about", priority: 0.4, changeFrequency: "monthly" },
  { path: "/terms", priority: 0.2, changeFrequency: "yearly" },
  { path: "/privacy", priority: 0.2, changeFrequency: "yearly" },
]

const newest = (dates: (string | null | undefined)[], fallback: Date): Date => {
  const times = dates.map((d) => (d ? Date.parse(d) : NaN)).filter((t) => !Number.isNaN(t))
  return times.length ? new Date(Math.max(...times)) : fallback
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getCanonicalSiteUrl()
  const now = new Date()

  let candidates: Awaited<ReturnType<typeof fetchIndexCandidates>> = []
  try {
    candidates = await fetchIndexCandidates()
  } catch (error) {
    // A sitemap is best-effort: serve the fixed pages rather than 500.
    console.error("sitemap: failed to load public plans", error)
  }
  // Only a plan with a readable address: a share link never goes in.
  const plans = indexablePlans(candidates).filter((plan) => plan.slug)
  const places = placePages(candidates)
  const latest = newest(plans.map((p) => p.updatedAt), now)

  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map(({ path, priority, changeFrequency }) => ({
    url: `${origin}${path}`,
    // Pages that list plans changed when a plan last did.
    lastModified: ["/", "/discover", "/explore", "/places"].includes(path) ? latest : now,
    changeFrequency,
    priority,
  }))

  for (const place of places) {
    entries.push({
      url: `${origin}${placePath(place.slug)}`,
      lastModified: newest(place.plans.map((p) => p.updatedAt), now),
      changeFrequency: "weekly",
      priority: 0.6,
    })
  }

  for (const plan of plans) {
    entries.push({
      url: tripUrl(plan, origin),
      lastModified: plan.updatedAt ? new Date(plan.updatedAt) : now,
      changeFrequency: "weekly",
      priority: 0.7,
    })
  }

  return entries
}
