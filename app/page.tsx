import type { Metadata } from "next"
import { cookies } from "next/headers"
import { preload } from "react-dom"
import { HomeGate } from "@/components/home/home-gate"
import { DESKTOP_QUERY, HERO_PHOTO, HOME_DESCRIPTION, HOME_SEARCH_TITLE, HOME_TITLE, SOCIAL, featuredCards, hasSessionCookie } from "@/lib/homepage"
import { jsonLdText, siteJsonLd } from "@/lib/seo"
import { getCanonicalSiteUrl } from "@/lib/site-url"
import { fetchHomepageFeatured } from "@/lib/homepage-data"
import { createClient } from "@/lib/supabase/server"

const PREVIEW = "/api/og/home"

export const metadata: Metadata = {
  title: { absolute: HOME_SEARCH_TITLE },
  alternates: { canonical: "/" },
  description: HOME_DESCRIPTION,
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "/",
    siteName: "tinerary",
    type: "website",
    images: [{ url: PREVIEW, width: 1200, height: 630, alt: HOME_TITLE }],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [PREVIEW],
  },
}

/**
 * "/". Someone with a session cookie gets their own home once the account is
 * confirmed. Everyone else gets the homepage straight away, featured trips
 * included, with the hero photo asked for before anything else.
 */
/** Story 105: Organization and WebSite, with Sid's Instagram and TikTok. */
function SiteStructuredData() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdText(siteJsonLd(getCanonicalSiteUrl(), [SOCIAL.instagram, SOCIAL.tiktok])) }}
    />
  )
}

export default async function HomePage() {
  const names = (await cookies()).getAll().map((c) => c.name)
  const maybeSignedIn = hasSessionCookie(names)

  if (maybeSignedIn)
    return (
      <>
        <SiteStructuredData />
        <HomeGate maybeSignedIn initialFeatured={null} />
      </>
    )

  // The hero photo first: the phone one on phones, the card on desktop.
  preload(HERO_PHOTO.phone.src, {
    as: "image",
    fetchPriority: "high",
    imageSrcSet: HERO_PHOTO.phone.srcSet,
    imageSizes: HERO_PHOTO.phone.sizes,
    media: `not all and ${DESKTOP_QUERY}`,
  })
  preload(HERO_PHOTO.desktop.src, {
    as: "image",
    fetchPriority: "high",
    imageSrcSet: HERO_PHOTO.desktop.srcSet,
    imageSizes: HERO_PHOTO.desktop.sizes,
    media: DESKTOP_QUERY,
  })

  const featured = featuredCards(await fetchHomepageFeatured(await createClient()))
  return (
    <>
      <SiteStructuredData />
      <HomeGate maybeSignedIn={false} initialFeatured={featured} />
    </>
  )
}
