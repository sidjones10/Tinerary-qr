import { shownName } from "@/lib/display-name"
import { createClient } from "@/lib/supabase/client"
import { fetchCardsByIds } from "@/lib/discover-data"
import { fetchPrivateAccount } from "@/lib/private-account"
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
  /** Set when Tinerary picked this person for a season that is out. */
  auteur: AuteurSeason | null
  /** Trips and events the viewer may see listed, newest first. */
  cards: DiscoverCardData[]
  /** Only ever filled for the owner: which of `cards` are private, to label them. */
  privateIds: string[]
}

export function authorDisplayName(profile: { name?: string | null; username?: string | null }): string {
  return shownName(profile)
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
 * Which of a person's shared trips their profile lists, newest first as given.
 * Everyone sees the public ones (none, for a private account). The owner also
 * sees their private ones, and those ids come back so the page can label them "private".
 */
export function profileListing(
  rows: { id: string; show_on_discover?: boolean | null }[],
  isOwner: boolean,
  /** Story 62: a private account's profile lists nothing to other people. */
  privateAccount = false,
): { ids: string[]; privateIds: string[] } {
  if (privateAccount && !isOwner) return { ids: [], privateIds: [] }
  const listed = rows.filter((row) => isOwner || row.show_on_discover === true)
  return {
    ids: listed.map((row) => row.id),
    privateIds: listed.filter((row) => row.show_on_discover !== true).map((row) => row.id),
  }
}

/**
 * Name, bio, city, auteur season and trips. A profile page opens for
 * everyone; what differs is the list. Others get this person's public trips
 * and events. The owner also gets their private ones.
 */
export async function getAuthorProfile(userId: string, viewerId?: string | null): Promise<AuthorProfile | null> {
  const supabase = createClient()
  const isOwner = !!viewerId && viewerId === userId
  const [{ data: profile }, privateAccount] = await Promise.all([
    supabase.from("profiles").select("id, name, username, bio, location, avatar_url").eq("id", userId).maybeSingle(),
    isOwner ? Promise.resolve(false) : fetchPrivateAccount(userId, supabase),
  ])
  if (!profile) return null

  const [{ data: picked }, { data: listed }] = await Promise.all([
    supabase
      .from("auteurs")
      .select("id, seasons:season_id(id, number, title, release_month, release_date, status)")
      .eq("profile_id", userId)
      .eq("is_published", true),
    (() => {
      const query = supabase.from("itineraries").select("id, show_on_discover").eq("user_id", userId).eq("is_public", true)
      // Someone else's private trips are never asked for, let alone shown;
      // nor anything at all on a private account.
      if (!isOwner && privateAccount) return Promise.resolve({ data: [] as { id: string; show_on_discover: boolean }[] })
      return (isOwner ? query : query.eq("show_on_discover", true)).order("created_at", { ascending: false }).limit(200)
    })(),
  ])
  const { ids, privateIds } = profileListing((listed ?? []) as any, isOwner, privateAccount)
  const cards: DiscoverCardData[] = await fetchCardsByIds(ids)

  const season = pickAuteurSeason((picked ?? []) as any)
  return {
    id: profile.id,
    name: authorDisplayName(profile),
    username: profile.username || null,
    bio: (profile.bio || "").trim() || null,
    city: (profile.location || "").trim() || null,
    avatarUrl: profile.avatar_url || null,
    auteur: season ? auteurSeason(season) : null,
    cards,
    privateIds,
  }
}
