import { createClient } from "@/lib/supabase/client"
import { localToday } from "@/lib/trip-dates"
import { upcomingFirst, toDiscoverCard, type DiscoverCardData } from "@/lib/discover"
import { isMissingColumn } from "@/lib/explore-data"
import { groupCoverMedia, type CoverMediaRow } from "@/lib/cover-media"

/**
 * Story 66: the cover photos for these cards, from itinerary_cover_media
 * (migration 125). Its read rule only gives a visitor the media of plans
 * that are on discover and not under review; the filter here says the same
 * so the owner's own reported photos stay off discover too. Before the
 * migration is applied the table is missing: the cards go out without media.
 */
export async function withCoverMedia(cards: DiscoverCardData[]): Promise<DiscoverCardData[]> {
  if (cards.length === 0) return cards
  try {
    const { data, error } = await createClient()
      .from("itinerary_cover_media")
      .select("itinerary_id, kind, url, poster_url, position, under_review")
      .in("itinerary_id", cards.map((card) => card.id))
      .eq("under_review", false)
      .order("position", { ascending: true })
    if (error || !Array.isArray(data)) return cards
    const grouped = groupCoverMedia(data as CoverMediaRow[])
    return cards.map((card) => (grouped.has(card.id) ? { ...card, coverMedia: grouped.get(card.id) } : card))
  } catch {
    return cards
  }
}

/**
 * The discover feed: public trips and events with at least one stop, in the
 * order the ranking inside Supabase gives (discover_score, migration 114).
 * Plans that are over still show; the ranking weighs them down. The viewer's
 * own calendar day is passed so "over" matches what they see.
 */
export async function fetchDiscoverCards(limit = 60): Promise<DiscoverCardData[]> {
  const supabase = createClient()
  const args = { p_ids: null, p_limit: limit, p_offset: 0 }
  let { data, error } = await supabase.rpc("discover_cards", { ...args, p_today: localToday() })
  // Before migration 114 is applied the function has no p_today: ask again without it.
  if (error && (error as { code?: string }).code === "PGRST202") ({ data, error } = await supabase.rpc("discover_cards", args))
  if (error) throw error
  return withCoverMedia((data ?? []).map(toDiscoverCard))
}

/**
 * Cards for known trips, in the order given. Trips the viewer may not read are
 * left out. Story 87: with their cover photos, as on discover, so the home
 * page's following tab, saved plans, profiles and explore show every photo.
 */
export async function fetchCardsByIds(ids: string[]): Promise<DiscoverCardData[]> {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 200)
  if (unique.length === 0) return []
  const { data, error } = await createClient().rpc("discover_cards", { p_ids: unique, p_limit: 200, p_offset: 0 })
  if (error) throw error
  return withCoverMedia((data ?? []).map(toDiscoverCard))
}

/** Trips from the people this person follows, newest first, plans that are over last. */
export async function fetchFollowingCards(
  userId: string,
): Promise<{ following: number; authors: string[]; cards: DiscoverCardData[] }> {
  const supabase = createClient()
  const { data: follows } = await supabase.from("user_follows").select("following_id").eq("follower_id", userId)
  const authors = Array.from(new Set((follows ?? []).map((f: any) => f.following_id).filter(Boolean)))
  if (authors.length === 0) return { following: 0, authors: [], cards: [] }
  const read = (hiddenColumn: boolean) => {
    let q = supabase.from("itineraries").select("id").in("user_id", authors).eq("is_public", true).eq("show_on_discover", true)
    // Story 78: plans an admin hid from discover stay off the following tab too.
    if (hiddenColumn) q = q.eq("hidden_from_discover", false)
    return q.order("created_at", { ascending: false }).limit(60)
  }
  const first = await read(true)
  // Before migration 120 the column doesn't exist yet: read without it.
  const rows = first.error && isMissingColumn(first.error) ? (await read(false)).data : first.data
  const cards = await fetchCardsByIds((rows ?? []).map((r: any) => r.id))
  return { following: authors.length, authors, cards: upcomingFirst(cards) }
}

/** What this person saved ("save") or liked ("like"), most recent first. */
export async function fetchKeptCards(userId: string, type: "save" | "like"): Promise<DiscoverCardData[]> {
  const { data } = await createClient()
    .from("saved_itineraries")
    .select("itinerary_id")
    .eq("user_id", userId)
    .eq("type", type)
    .order("created_at", { ascending: false })
    .limit(200)
  return fetchCardsByIds((data ?? []).map((r: any) => r.itinerary_id))
}
