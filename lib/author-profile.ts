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
  /**
   * False when the author keeps their profile private, or followers-only and
   * the viewer does not follow them. Nothing else about them is then loaded.
   */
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

/** A profile this viewer may not open: it exists, and that is all the page is told. */
export function closedProfile(id: string): AuthorProfile {
  return { id, name: "", username: null, bio: null, city: null, avatarUrl: null, visible: false, auteur: null, cards: [] }
}

/**
 * Name, bio, city, auteur season and published trips. The profile's own
 * setting decides whether this viewer may open it: public for anyone,
 * followers-only for followers, private for the owner alone. A closed profile
 * comes back with nothing but its id.
 */
export async function getAuthorProfile(userId: string, viewerId?: string | null): Promise<AuthorProfile | null> {
  const supabase = createClient()
  const { data: open } = await supabase.rpc("can_view_profile", { viewer_id: viewerId ?? null, target_id: userId })
  if (open === false && viewerId !== userId) {
    const { data: exists } = await supabase.from("profiles").select("id").eq("id", userId).maybeSingle()
    return exists ? closedProfile(userId) : null
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, name, username, bio, location, avatar_url")
    .eq("id", userId)
    .maybeSingle()
  if (!profile) return null

  const [{ data: picked }, { data: listed }] = await Promise.all([
    supabase
      .from("auteurs")
      .select("id, seasons:season_id(id, number, title, release_month, release_date, status)")
      .eq("profile_id", userId)
      .eq("is_published", true),
    supabase
      .from("itineraries")
      .select("id")
      .eq("user_id", userId)
      .eq("is_public", true)
      .order("created_at", { ascending: false })
      .limit(200),
  ])
  const cards: DiscoverCardData[] = await fetchCardsByIds((listed ?? []).map((row: any) => row.id))

  const season = pickAuteurSeason((picked ?? []) as any)
  return {
    id: profile.id,
    name: authorDisplayName(profile),
    username: profile.username || null,
    bio: (profile.bio || "").trim() || null,
    city: (profile.location || "").trim() || null,
    avatarUrl: profile.avatar_url || null,
    visible: true,
    auteur: season ? auteurSeason(season) : null,
    cards,
  }
}
