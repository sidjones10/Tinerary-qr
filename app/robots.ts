import type { MetadataRoute } from "next"
import { getCanonicalSiteUrl } from "@/lib/site-url"

/**
 * Story 105: pages that must not be indexed say so with a noindex header
 * (lib/seo.ts NOINDEX_ROUTES). They are not disallowed here, because a
 * crawler that may not fetch a page never reads its noindex and can still
 * list the bare address.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = getCanonicalSiteUrl()

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          // Print view duplicates the plan page.
          "/itinerary/*/print",
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  }
}
