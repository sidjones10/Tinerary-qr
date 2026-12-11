import { shownName } from "@/lib/display-name"
import { createClient } from "@/lib/supabase/server"
import { isTripKind, tripDateLine } from "@/lib/trip-type"
import type { TripCardData } from "@/components/trip-card"
import type { Auteur, Season } from "@/lib/seasons"

/** Every season, read fresh from the database on each request. */
export async function getSeasons(): Promise<Season[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("seasons")
    .select("id, number, title, release_month, release_date, status")
    .order("number", { ascending: true })
  if (error || !data) return []
  return data as Season[]
}

export async function getSeasonAuteurs(seasonId: string): Promise<Auteur[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("auteurs")
    .select("id, name, tier, bio, image_url, profile_id")
    .eq("season_id", seasonId)
    .eq("is_published", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
  if (error || !data) return []
  return data.map((row: any) => ({
    id: row.id,
    name: row.name,
    tier: row.tier,
    bio: row.bio || "",
    imageUrl: row.image_url || null,
    profileId: row.profile_id || null,
  }))
}

/** The season's featured itineraries: public ones attached to it. */
export async function getSeasonItineraries(seasonId: string): Promise<TripCardData[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("itineraries")
    .select(
      "id, title, location, image_url, start_date, end_date, kind, date_tbd, profiles:user_id(id, name, username, avatar_url)",
    )
    .eq("season_id", seasonId)
    .eq("is_public", true).eq("show_on_discover", true)
    .order("created_at", { ascending: true })
  if (error || !data) return []
  return data.map((row: any) => {
    const owner = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    return {
      id: row.id,
      title: (row.title || "").trim(),
      location: row.location || null,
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
    }
  })
}
