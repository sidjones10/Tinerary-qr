import { createClient } from "@/lib/supabase/client"
import { fetchCardsByIds } from "@/lib/discover-data"
import type { DiscoverCardData } from "@/lib/discover"
import { auteurSeason, type AuteurSeason } from "@/lib/profile-page"
import { isSeasonReleased, type Season } from "@/lib/seasons"

/** The stable, public URL of an author's profile. Keyed on the account id, so renaming never breaks it. */
export function authorHref(userId: string): string {
  return `/user/${userId}`
}

/** Guests who tap Follow make an account and land back on the profile. */
export function followSignupHref(userId: string): string {
  return `/auth?tab=signup&redirectTo=${encodeURIComponent(authorHref(userId))}`
}

/** The same for someone who already has an account. */
export function followSigninHref(userId: string): string {
  return `/auth?redirectTo=${encodeURIComponent(authorHref(userId))}`
}

export interface AuthorProfile {
  id: string
  name: string
  username: string | null
  bio: string | null
  city: string | null
  avatarUrl: string | null
  /** False when the author keeps their profile private or followers-only. */
  visible: boolean
  /** Set when Tinerary picked this person for a season that is out. */
  auteur: AuteurSeason | null
  /** Published trips and events, newest first. */
  cards: DiscoverCardData[]
}

export function authorDisplayName(profile: { name?: string | null; username?: string | null }): string {
  return (profile.name || "").trim() || (profile.username || "").trim() || "Tinerary traveler"
}

/**
 * The season an auteur badge names: the newest released season this person
 * was picked for. Null when there is none, so no badge is shown.
 */
export function pickAuteurSeason(rows: { seasons: Season | Season[] | null }[], today?: string): Season | null {
  const seasons = rows
    .map((row) => (Array.isArray(row.seasons) ? row.seasons[0] : row.seasons))
    .filter((season): season is Season => !!season && isSeasonReleased(season, today))
  seasons.sort((a, b) => b.number - a.number)
  return seasons[0] ?? null
}

/**
 * Name, bio, city, auteur season and published trips. Row-level security
 * decides what the viewer may read; `viewerId` only lets an owner see their
 * own page while their profile is private.
 */
export async function getAuthorProfile(userId: string, viewerId?: string | null): Promise<AuthorProfile | null> {
  const supabase = createClient()
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, name, username, bio, location, avatar_url")
    .eq("id", userId)
    .maybeSingle()
  if (!profile) return null

  const [{ data: privacy }, { data: picked }] = await Promise.all([
    supabase.rpc("get_profile_privacy", { target_user_id: userId }),
    supabase
      .from("auteurs")
      .select("id, seasons:season_id(id, number, title, release_month, release_date, status)")
      .eq("profile_id", userId)
      .eq("is_published", true),
  ])
  const visible = (privacy ?? "public") === "public" || viewerId === userId

  let cards: DiscoverCardData[] = []
  if (visible) {
    const { data } = await supabase
      .from("itineraries")
      .select("id")
      .eq("user_id", userId)
      .eq("is_public", true)
      .order("created_at", { ascending: false })
      .limit(200)
    cards = await fetchCardsByIds((data ?? []).map((row: any) => row.id))
  }

  const season = pickAuteurSeason((picked ?? []) as any)
  return {
    id: profile.id,
    name: authorDisplayName(profile),
    username: profile.username || null,
    bio: (profile.bio || "").trim() || null,
    city: (profile.location || "").trim() || null,
    avatarUrl: profile.avatar_url || null,
    visible,
    auteur: season ? auteurSeason(season) : null,
    cards,
  }
}
