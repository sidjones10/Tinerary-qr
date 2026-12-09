import { createClient } from "@supabase/supabase-js"
import { getSiteUrl } from "@/lib/site-url"

/**
 * What a link preview is allowed to say about a trip.
 *
 * Read with the anonymous key, so row-level security decides: a private trip
 * (or one whose owner's profile is not public) comes back as null and the
 * preview falls back to the generic site card instead of leaking its title.
 */
export interface SharedTrip {
  id: string
  title: string
  description: string | null
  location: string | null
  imageUrl: string | null
  dateRange: string | null
}

function publicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** "Feb 4 – Feb 6, 2026". Dates are plain calendar days, so format them in UTC. */
export function formatShareDateRange(start?: string | null, end?: string | null): string | null {
  if (!start) return null

  const day = (value: string, withYear: boolean) =>
    new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    })

  // A missing, identical or earlier end date is shown as the single start day.
  if (!end || end.slice(0, 10) <= start.slice(0, 10)) return day(start, true)

  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return `${day(start, !sameYear)} – ${day(end, true)}`
}

/** The one URL a trip is shared as: no query string, no trailing slash. */
export function canonicalTripUrl(id: string, origin: string = getSiteUrl()): string {
  return `${origin.replace(/\/$/, "")}/event/${id}`
}

export async function getPublicTripForSharing(id: string): Promise<SharedTrip | null> {
  if (!UUID.test(id)) return null

  const supabase = publicClient()
  if (!supabase) return null

  const { data } = await supabase
    .from("itineraries")
    .select("id, title, description, location, image_url, start_date, end_date")
    .eq("id", id)
    .eq("is_public", true)
    .maybeSingle()

  if (!data) return null

  return {
    id: data.id,
    title: (data.title || "").trim() || "A trip on Tinerary",
    description: data.description?.trim() || null,
    location: data.location?.trim() || null,
    imageUrl: data.image_url || null,
    dateRange: formatShareDateRange(data.start_date, data.end_date),
  }
}
