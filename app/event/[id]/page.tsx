import { notFound, redirect } from "next/navigation"
import { TripPageClient } from "@/components/trip-page-client"
import { createClient } from "@/lib/supabase/server"
import { tripPath } from "@/lib/trip-link"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * /event/[id] is the old address of a trip. It still works: a public plan, or
 * a plan the visitor is on, sends them on to /p/[slug], query string included.
 *
 * The lookup runs as the visitor. A trip they cannot read does not redirect,
 * so its link is not handed to someone holding only the id; the page below
 * then shows the usual "not shared" state.
 *
 * An id with no trip behind it (deleted, or never there) is a 404.
 */
export default async function EventPage({ params, searchParams }: PageProps) {
  const { id } = await params

  if (!UUID.test(id)) notFound()

  {
    const supabase = await createClient()
    const { data } = await supabase.from("itineraries").select("id, slug, is_public, show_on_discover").eq("id", id).maybeSingle()
    // Story 89: a private plan's readable address says "private now" to
    // anyone not on it, so only a public plan, or someone on the plan, is sent
    // there. Anyone else holding an /event/ link (an old email) stays here and
    // the plan opens as it always did.
    const goes =
      !!data?.slug &&
      ((data.is_public === true && data.show_on_discover === true) ||
        (await supabase.rpc("is_on_trip", { p_itinerary_id: id }).then(({ data: on }) => on === true, () => false)))
    if (data?.slug && goes) {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(await searchParams)) {
        for (const v of Array.isArray(value) ? value : [value]) {
          if (v !== undefined) query.append(key, v)
        }
      }
      const qs = query.toString()
      redirect(`${tripPath(data)}${qs ? `?${qs}` : ""}`)
    }
    if (!data) {
      // Not readable. Missing altogether, or just not shared with this visitor?
      const { data: exists, error } = await supabase.rpc("trip_exists", { p_id: id })
      if (!error && exists === false) notFound()
    }
  }

  return <TripPageClient id={id} />
}
