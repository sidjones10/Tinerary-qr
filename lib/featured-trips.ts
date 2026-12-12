import { shownName } from "@/lib/display-name"
import { placeForCards } from "@/lib/stop-address"
import { formatStopTime, tripTimeZone } from "@/lib/stop-times"
import { createClient } from "@/lib/supabase/client"
import { isTripKind, tripDateLine } from "@/lib/trip-type"
import { generalizeLocation } from "@/lib/location-utils"

export interface FeaturedTripActivity {
  id: string
  title: string
  time: string | null
  location: string | null
  description: string | null
}

export interface FeaturedTrip {
  id: string
  slug: string | null
  title: string
  description: string | null
  location: string | null
  imageUrl: string | null
  dates: string
  isTrip: boolean
  author: { name: string; username: string | null; avatarUrl: string | null } | null
  activities: FeaturedTripActivity[]
}

/**
 * The curated trips (itineraries.is_featured) shown to logged-out visitors on
 * the homepage. Read with the visitor's own (anonymous) access, so row-level
 * security still applies.
 */
export async function getFeaturedTrips(limit = 6): Promise<FeaturedTrip[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("itineraries")
    .select(
      `id, slug, title, description, location, start_date, end_date, kind, date_tbd, image_url, share_precise_location, timezone,
       profiles:user_id(id, name, username, avatar_url),
       activities(id, title, location, start_time, description)`,
    )
    .eq("is_public", true).eq("show_on_discover", true)
    .eq("is_featured", true)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error || !data) return []

  return data.map((row: any) => {
    const owner = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    const hidePrecise = row.share_precise_location === false
    // Story 63: featured cards never carry a street address.
    const place = (value: string | null) => placeForCards(value && hidePrecise ? generalizeLocation(value) : value)

    const activities: FeaturedTripActivity[] = [...(row.activities ?? [])]
      .sort((a, b) => String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")))
      .map((activity) => ({
        id: activity.id,
        title: activity.title,
        time: activity.start_time
          ? formatStopTime(activity.start_time, tripTimeZone(row))
          : null,
        location: place(activity.location),
        description: activity.description,
      }))

    return {
      id: row.id,
      slug: row.slug ?? null,
      title: (row.title || "").trim(),
      description: row.description,
      location: place(row.location) || null,
      imageUrl: row.image_url || null,
      dates: tripDateLine(row.start_date, row.end_date, row.date_tbd),
      isTrip: isTripKind(row.kind, row.start_date, row.end_date),
      author: owner
        ? {
            id: owner.id,
            name: shownName(owner),
            username: owner.username || null,
            avatarUrl: owner.avatar_url || null,
          }
        : null,
      activities,
    }
  })
}
