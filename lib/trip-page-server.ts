import { cache } from "react"
import { createClient } from "@supabase/supabase-js"
import type { TripPageTrip } from "@/components/trip-page/trip-page-view"
import { censorText } from "@/lib/content-moderation"
import { generalizeLocation } from "@/lib/location-utils"
import { addressMap, shownPlace, stopArea } from "@/lib/stop-address"
import { NO_NOTES, noteMap, shownNote, type TripNotes } from "@/lib/stop-notes"
import { tripTimeZone } from "@/lib/stop-times"
import { buildTripDays } from "@/lib/trip-days"
import { fetchTripOwner, type TripOwner } from "@/lib/trip-owner"
import { shownName } from "@/lib/display-name"
import { isTripKind } from "@/lib/trip-type"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * The trip page as a logged-out visitor may read it, loaded on the server so
 * the first HTML carries the title, dates and stops as real text.
 *
 * Read with the anonymous key: row-level security decides, exactly as it does
 * for a logged-out browser. A shared trip (private or public) comes
 * back; a private one is null and the page falls back to the client, which
 * knows who is signed in. No sign-in check runs here.
 *
 * Cached per request, so the page and anything else in the same render share
 * one read.
 */
export const loadPublicTripPage = cache(async (id: string, shareToken: string | null = null): Promise<TripPageTrip | null> => {
  if (!UUID.test(id)) return null
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  try {
    const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const [{ data: row }, { data: activities }, owner] = await Promise.all([
      supabase
        .from("itineraries")
        .select(
          "id, slug, title, kind, location, start_date, end_date, date_tbd, user_id, share_precise_location, timezone, show_on_discover",
        )
        .eq("id", id)
        .eq("is_public", true)
        .maybeSingle(),
      supabase.from("activities").select("*").eq("itinerary_id", id).order("start_time", { ascending: true }),
      // Name and photo only; the profile row itself is never read here.
      fetchTripOwner(supabase, id),
    ])
    if (!row) return null

    // Story 91: exact addresses and notes only for someone on the plan,
    // which a logged-out visitor is only by holding the share link, or when
    // the owner shows them to everyone (stories 63, 90).
    const args = { p_itinerary_id: id, p_guest_token: null, p_share_token: shareToken }
    const [{ data: exact }, { data: notes }, { data: access }] = await Promise.all([
      supabase.rpc("trip_stop_addresses", args),
      supabase.rpc("trip_notes", args),
      supabase.rpc("plan_access", args),
    ])
    const onPlan = (access as { on_plan?: boolean } | null)?.on_plan === true
    return toPublicTripPage(row, activities ?? [], owner, addressMap(exact), noteMap(notes), onPlan)
  } catch {
    // Never let the preview read break the page; the client loads it instead.
    return null
  }
})

/** Shape a public trip row and its stops the way the trip page shows them to a visitor. */
export function toPublicTripPage(
  row: any,
  activities: any[],
  owner: TripOwner | null = null,
  /** Exact addresses this visitor may see, by stop id (trip_stop_addresses). */
  addresses: Record<string, string> = {},
  /** Notes this visitor may see (trip_notes). */
  notes: TripNotes = NO_NOTES,
  /** Story 91: this visitor is on the plan (opened its share link). */
  onPlan = false,
): TripPageTrip {
  const isTrip = isTripKind(row.kind, row.start_date, row.end_date)
  // A visitor never gets the precise place when the organiser turned that off.
  const place = (value: string | null | undefined) =>
    value && row.share_precise_location === false ? generalizeLocation(value) : (value ?? null)
  const listed = row.show_on_discover === true
  // Story 91: anyone not on the plan gets the area, never the street address,
  // and no note, listed on discover or not.
  const hide = !onPlan

  const days = buildTripDays(activities, isTrip, row.start_date, tripTimeZone(row)).map((day) => ({
    ...day,
    activities: day.activities.map((stop) => ({
      ...stop,
      location: place(shownPlace(stop.location, stop.id ? addresses[stop.id] : null, { listed: hide })),
      // Story 90: a visitor gets no note unless trip_notes() gave it.
      description: shownNote(stop.description, stop.id ? notes.stops[stop.id] : null, { listed: hide }),
    })),
  }))

  return {
    id: row.id,
    slug: row.slug ?? null,
    title: censorText(row.title || "") || row.title,
    isTrip,
    // A plan's own place, too: the area only, for anyone not on the plan.
    location: hide ? stopArea(place(row.location)) : place(row.location),
    start_date: row.start_date,
    end_date: row.end_date,
    date_tbd: row.date_tbd ?? false,
    user_id: row.user_id ?? null,
    host_name: shownName(owner),
    host_avatar: owner?.avatar_url ?? null,
    host_profile_open: owner?.profile_open ?? true,
    listed,
    on_plan: onPlan,
    days,
  }
}
