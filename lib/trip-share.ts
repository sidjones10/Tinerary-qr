import { createClient } from "@supabase/supabase-js"
import { placeForCards } from "@/lib/stop-address"
import { getSiteUrl } from "@/lib/site-url"
import { eventWhenText, tripTimeZone } from "@/lib/stop-times"
import { formatTripDates } from "@/lib/trip-dates"
import { isTripSlug, tripShareUrl, tripUrl } from "@/lib/trip-link"

/**
 * What a link preview is allowed to say about a trip.
 *
 * Read with the anonymous key, so row-level security decides: a private trip
 * (or one whose owner's profile is not public) comes back as null and the
 * preview falls back to the generic site card instead of leaking its title.
 */
export interface SharedTrip {
  id: string
  slug: string | null
  title: string
  description: string | null
  location: string | null
  imageUrl: string | null
  /** A trip: its date range. An event: its day and time, "sat, feb 7 · 7:30 pm". */
  dateRange: string | null
  /** The first few stops, in order, for the preview's description. */
  stops?: string[]
  /** True for a public trip. A private one opens from its link but is kept out of search engines. */
  listed?: boolean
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

/**
 * The one URL a trip is shared as: /p/<slug>, no query string, no trailing
 * slash. Without a slug it is the /event/<id> address, which redirects there.
 */
export function canonicalTripUrl(id: string, origin: string = getSiteUrl(), slug?: string | null): string {
  return tripUrl({ id, slug }, origin)
}

/**
 * The link the owner sends to friends: the plan's share link (story 89), or,
 * without its token, the canonical link with the story 83 share mark.
 */
export function sharedTripUrl(
  id: string,
  origin: string = getSiteUrl(),
  slug?: string | null,
  shareToken?: string | null,
): string {
  return tripShareUrl({ id, slug, shareToken }, origin)
}

/**
 * The id behind a /p/<slug> address, or null when there is no such plan.
 * A private plan only answers to its random link, never to its title.
 * Answers for private plans too (the id says nothing about them); what the
 * visitor may then read is decided by row-level security as usual.
 */
export async function resolveTripSlug(slug: string): Promise<string | null> {
  const value = slug.trim().toLowerCase()
  if (!isTripSlug(value)) return null

  const supabase = publicClient()
  if (!supabase) return null

  const { data } = await supabase.rpc("resolve_trip_slug", { p_slug: value })
  return typeof data === "string" ? data : null
}

/** What a /p/ address is (story 89, resolve_trip_address in migration 131). */
export type TripAddress =
  | { found: false }
  | {
      found: true
      id: string
      /** share: the plan's share link. readable: made after story 89. legacy: existed before it. */
      kind: "share" | "readable" | "legacy"
      deleted: boolean
      /** The plan's readable address today. */
      slug: string | null
      /** On discover today. */
      public: boolean
    }

/** What lies behind /p/<address>. Null when the question could not be asked. */
export async function resolveTripAddress(address: string): Promise<TripAddress | null> {
  const value = address.trim().toLowerCase()
  if (!isTripSlug(value)) return { found: false }
  const supabase = publicClient()
  if (!supabase) return null
  const { data, error } = await supabase.rpc("resolve_trip_address", { p_address: value })
  if (error || !data || typeof data !== "object") return null
  const row = data as Record<string, unknown>
  if (row.found !== true) return { found: false }
  const kind = row.kind === "share" || row.kind === "readable" ? row.kind : "legacy"
  return {
    found: true,
    id: String(row.id),
    kind,
    deleted: row.deleted === true,
    slug: typeof row.slug === "string" ? row.slug : null,
    public: row.public === true,
  }
}

/**
 * Where an old readable link of a private plan leads now: the plan's current
 * link, for someone on the plan (owner, added, invited), otherwise null. The
 * database decides who (supabase/migrations/111_private_links_finish.sql), so
 * pass a client carrying the visitor's own session.
 */
export async function resolveOldTripLink(
  slug: string,
  supabase: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> },
): Promise<string | null> {
  const value = slug.trim().toLowerCase()
  if (!isTripSlug(value)) return null
  const { data, error } = await supabase.rpc("resolve_old_trip_link", { p_slug: value })
  if (error || typeof data !== "string" || !isTripSlug(data)) return null
  return data
}

/** How many stops a link preview names. */
export const PREVIEW_STOPS = 3

export async function getPublicTripForSharing(id: string): Promise<SharedTrip | null> {
  if (!UUID.test(id)) return null

  const supabase = publicClient()
  if (!supabase) return null

  const { data } = await supabase
    .from("itineraries")
    .select("id, slug, title, description, location, image_url, start_date, end_date, show_on_discover, kind, timezone")
    .eq("id", id)
    .eq("is_public", true)
    .maybeSingle()

  if (!data) return null

  // The first stops, in the order the page lists them. Optional: a failed
  // read just leaves them out of the description.
  const { data: stopRows } = await supabase
    .from("activities")
    .select("title, start_time")
    .eq("itinerary_id", id)
    .order("start_time", { ascending: true })
    .limit(PREVIEW_STOPS)
  const stops = (stopRows ?? []).map((row) => (row.title || "").trim()).filter(Boolean)

  // An event is one day, so its preview says when it starts on the event's own
  // clock. A trip keeps its date range.
  const when =
    data.kind === "event"
      ? eventWhenText(data.start_date, (stopRows ?? []).map((row) => row.start_time), tripTimeZone(data)) ||
        formatTripDates(data.start_date, data.end_date)
      : formatTripDates(data.start_date, data.end_date)

  return {
    id: data.id,
    slug: data.slug ?? null,
    title: (data.title || "").trim() || "A trip on Tinerary",
    description: data.description?.trim() || null,
    // Story 63: link previews never carry a street address.
    location: placeForCards(data.location),
    imageUrl: data.image_url || null,
    dateRange: when || null,
    stops,
    listed: data.show_on_discover === true,
  }
}
