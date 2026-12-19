import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { TripDeleted, TripPrivateNow } from "@/components/trip-not-found"
import { TripPageClient } from "@/components/trip-page-client"
import { tripMetadata, NOINDEX } from "@/lib/trip-metadata"
import { loadPublicTripPage } from "@/lib/trip-page-server"
import { createClient } from "@/lib/supabase/server"
import { fetchTripOwner } from "@/lib/trip-owner"
import { shownName } from "@/lib/display-name"
import { canonicalTripUrl, resolveTripAddress, type TripAddress } from "@/lib/trip-share"
import { PlanStructuredData } from "@/components/plan-structured-data"
import { getCanonicalSiteUrl } from "@/lib/site-url"

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

type Found = Extract<TripAddress, { found: true }>

/** A readable address made after story 89, of a plan that is private now. */
function privateReadable(address: Found): boolean {
  return address.kind === "readable" && !address.public
}

/** Link preview. Nothing about a plan behind a "private now" page. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const address = await resolveTripAddress(slug)
  if (!address?.found || address.deleted || privateReadable(address)) return { robots: NOINDEX }
  return tripMetadata(address.id, address.slug ?? slug.toLowerCase())
}

function queryString(search: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) query.append(key, v)
  }
  const qs = query.toString()
  return qs ? `?${qs}` : ""
}

/**
 * /p/<address> opens a plan (story 89). The address is one of:
 *
 *   its share link      /p/3f0c…  opens the plan for someone invited: the
 *                       details too (story 91)
 *   an address it had   any link that existed before story 89. Opens the
 *   before story 89     plan for whoever holds it (Sid, 12 Dec 2026), in
 *                       the public view unless they are on the plan.
 *   its readable one    opens a public plan in the public view. While the
 *                       plan is private it says so, and whose it is, to
 *                       anyone not on the plan.
 *
 * No address ever stops working while its plan exists. Only a plan that was
 * really deleted says "deleted".
 */
export default async function ShortTripPage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const address = await resolveTripAddress(slug)
  if (!address?.found) notFound()
  if (address.deleted) return <TripDeleted />

  if (privateReadable(address)) {
    const supabase = await createClient()
    const { data: onPlan } = await supabase.rpc("is_on_trip", { p_itinerary_id: address.id })
    if (onPlan !== true) {
      const owner = await fetchTripOwner(supabase, address.id)
      const here = `/p/${slug.toLowerCase()}`
      return <TripPrivateNow ownerName={owner ? shownName(owner) : null} signInHref={`/auth?redirectTo=${encodeURIComponent(here)}`} />
    }
  }

  // An old readable address of a public plan moves to the one it has today,
  // so discover, search engines and shared links agree.
  const lower = slug.toLowerCase()
  if (address.kind === "legacy" && address.public && address.slug && address.slug !== lower) {
    redirect(`/p/${address.slug}${queryString((await searchParams) ?? {})}`)
  }

  // Story 91: only the share link itself puts a visitor on the plan. The
  // first HTML is always the public view: the server can't tell whether this
  // device's answer was removed or is waiting for the owner's ok, so the
  // details come with the browser's own read, which can.
  const shareToken = address.kind === "share" ? lower : null
  const initial = await loadPublicTripPage(address.id)
  const client = <TripPageClient id={address.id} initial={initial} shareToken={shareToken} />
  // Story 105: only a public plan's readable address carries structured data, never a share link.
  if (!initial || shareToken) return client
  return (
    <>
      <PlanStructuredData trip={initial} url={canonicalTripUrl(address.id, getCanonicalSiteUrl(), initial.slug)} />
      {client}
    </>
  )
}
