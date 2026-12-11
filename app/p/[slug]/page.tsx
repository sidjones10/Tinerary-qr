import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { TripPageClient } from "@/components/trip-page-client"
import { tripMetadata } from "@/lib/trip-metadata"
import { loadPublicTripPage } from "@/lib/trip-page-server"
import { createClient } from "@/lib/supabase/server"
import { resolveOldTripLink, resolveTripSlug } from "@/lib/trip-share"

interface PageProps {
  params: Promise<{ slug: string }>
}

/** Link preview for the short address: the same card the trip always had. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const id = await resolveTripSlug(slug)
  if (!id) return { robots: { index: false, follow: false } }
  return tripMetadata(id, slug.toLowerCase())
}

/**
 * /p/[slug] is the public address of a trip or event: short, readable, and
 * the one that copy link, share, previews and print all hand out.
 *
 * A public trip is read here, on the server, so the first HTML already holds
 * its title, dates and stops; the client then takes over for sign-in,
 * answers and everything personal.
 */
export default async function ShortTripPage({ params }: PageProps) {
  const { slug } = await params
  const id = await resolveTripSlug(slug)
  if (!id) {
    // A private plan's old readable link leads on to its random link, but
    // only for someone already on the plan. Anyone else: not found, as for
    // any link that leads nowhere.
    const now = await resolveOldTripLink(slug, await createClient()).catch(() => null)
    if (now) redirect(`/p/${now}`)
    notFound()
  }
  const initial = await loadPublicTripPage(id)
  return <TripPageClient id={id} initial={initial} />
}
