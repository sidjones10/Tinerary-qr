import { redirect } from "next/navigation"
import { TripPageClient } from "@/components/trip-page-client"
import { createClient } from "@/lib/supabase/server"
import { tripPath } from "@/lib/trip-link"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * /event/[id] is the old address of a trip. It still works: when the visitor
 * can see the trip it sends them on to /p/[slug], query string included.
 *
 * The lookup runs as the visitor. A trip they cannot read (private, or not
 * there) does not redirect, so its slug, which is made from its title, is
 * not handed to someone holding only the id; the page below then shows the
 * usual "private" or "not found" state.
 */
export default async function EventPage({ params, searchParams }: PageProps) {
  const { id } = await params

  if (UUID.test(id)) {
    const supabase = await createClient()
    const { data } = await supabase.from("itineraries").select("id, slug").eq("id", id).maybeSingle()
    if (data?.slug) {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(await searchParams)) {
        for (const v of Array.isArray(value) ? value : [value]) {
          if (v !== undefined) query.append(key, v)
        }
      }
      const qs = query.toString()
      redirect(`${tripPath(data)}${qs ? `?${qs}` : ""}`)
    }
  }

  return <TripPageClient id={id} />
}
