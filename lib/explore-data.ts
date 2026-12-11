import { createClient } from "@/lib/supabase/client"
import { upcomingRowsFirst, toExploreTrip, type ExploreTrip } from "@/lib/explore"

/** PostgREST's answer when a column the query names isn't in the database yet. */
export function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42703" || /column .* does not exist/i.test(error.message ?? ""))
}

/** How many shared trips explore reads at once. Past this it needs a search on the server. */
export const EXPLORE_LIMIT = 500

/**
 * Every trip and event on discover, newest first, with its stop names and
 * categories: the same set the discover feed draws from (public, shown on
 * discover, not a template, at least one stop). Plans that are over come last.
 */
export async function fetchExploreTrips(): Promise<ExploreTrip[]> {
  const supabase = createClient()
  const read = (hiddenColumn: boolean) => {
    let q = supabase
      .from("itineraries")
      .select("id, title, kind, start_date, end_date, date_tbd, location, share_precise_location, is_template")
      .eq("is_public", true)
      .eq("show_on_discover", true)
    // Story 78: plans an admin hid from discover stay off explore too.
    if (hiddenColumn) q = q.eq("hidden_from_discover", false)
    return q.order("created_at", { ascending: false }).limit(EXPLORE_LIMIT)
  }
  let { data: rows, error } = await read(true)
  // Before migration 120 the column doesn't exist yet: read without it.
  if (error && isMissingColumn(error)) ({ data: rows, error } = await read(false))
  if (error) throw error
  const trips = upcomingRowsFirst((rows ?? []) as any[]).filter((row: any) => !row.is_template)
  if (trips.length === 0) return []

  const ids = trips.map((row: any) => row.id)
  const [stops, categories] = await Promise.all([
    supabase.from("activities").select("itinerary_id, title").in("itinerary_id", ids).limit(5000),
    supabase.from("itinerary_categories").select("itinerary_id, category").in("itinerary_id", ids).limit(5000),
  ])
  if (stops.error) throw stops.error

  const stopsBy = new Map<string, string[]>()
  for (const s of stops.data ?? []) stopsBy.set(s.itinerary_id, [...(stopsBy.get(s.itinerary_id) ?? []), s.title])
  const catsBy = new Map<string, string[]>()
  for (const c of categories.data ?? []) catsBy.set(c.itinerary_id, [...(catsBy.get(c.itinerary_id) ?? []), c.category])

  return trips
    .filter((row: any) => (stopsBy.get(row.id) ?? []).length >= 1)
    .map((row: any) => toExploreTrip(row, stopsBy.get(row.id), catsBy.get(row.id)))
}
