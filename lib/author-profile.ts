import { createClient } from "@/lib/supabase/client"
import { isTripKind, tripDateLine } from "@/lib/trip-type"
import type { TripCardData } from "@/components/trip-card"

/** The stable, public URL of an author's profile. Keyed on the account id, so renaming never breaks it. */
export function authorHref(userId: string): string {
  return `/user/${userId}`
}

/** Guests who tap Follow make an account and land back on the profile. */
export function followSignupHref(userId: string): string {
  return `/auth?tab=signup&redirectTo=${encodeURIComponent(authorHref(userId))}`
}

export interface AuthorProfile {
  id: string
  name: string
  username: string | null
  bio: string | null
  avatarUrl: string | null
  followers: number
  /** False when the author keeps their profile private or followers-only. */
  visible: boolean
  trips: TripCardData[]
}

export function authorDisplayName(profile: { name?: string | null; username?: string | null }): string {
  return (profile.name || "").trim() || (profile.username || "").trim() || "Tinerary traveler"
}

function toCard(row: any, author: TripCardData["author"]): TripCardData {
  return {
    id: row.id,
    title: (row.title || "").trim(),
    location: row.location || null,
    imageUrl: row.image_url || null,
    dates: tripDateLine(row.start_date, row.end_date, row.date_tbd),
    isTrip: isTripKind(row.kind, row.start_date, row.end_date),
    author,
  }
}

const TRIP_COLUMNS = "id, title, location, image_url, start_date, end_date, kind, date_tbd, user_id, created_at"

/** Name, bio and published trips. Row-level security decides what a guest may read. */
export async function getAuthorProfile(userId: string): Promise<AuthorProfile | null> {
  const supabase = createClient()
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, name, username, bio, avatar_url, followers_count")
    .eq("id", userId)
    .maybeSingle()
  if (!profile) return null

  const { data: privacy } = await supabase.rpc("get_profile_privacy", { target_user_id: userId })
  const visible = (privacy ?? "public") === "public"

  const name = authorDisplayName(profile)
  const author = { id: profile.id, name, username: profile.username || null, avatarUrl: profile.avatar_url || null }

  let trips: TripCardData[] = []
  if (visible) {
    const { data } = await supabase
      .from("itineraries")
      .select(TRIP_COLUMNS)
      .eq("user_id", userId)
      .eq("is_public", true)
      .order("created_at", { ascending: false })
      .limit(60)
    trips = (data ?? []).map((row: any) => toCard(row, author))
  }

  return {
    id: profile.id,
    name,
    username: profile.username || null,
    bio: profile.bio || null,
    avatarUrl: profile.avatar_url || null,
    followers: profile.followers_count || 0,
    visible,
    trips,
  }
}
