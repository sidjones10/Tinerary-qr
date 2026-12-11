import type { SupabaseClient } from "@supabase/supabase-js"
import type { TripDataCounts, UserDataCounts } from "@/lib/admin-actions"

/**
 * Story 78: count what an admin action would remove, so the confirm can say
 * "deletes 6 trips and events" instead of "all data". Reads only, with the
 * service-role client. A count that fails comes back null and the confirm
 * says the line without a number rather than guessing.
 */

async function count(client: SupabaseClient<any, any, any>, table: string, column: string, value: string, extra?: (q: any) => any) {
  try {
    let q: any = client.from(table).select("*", { count: "exact", head: true }).eq(column, value)
    if (extra) q = extra(q)
    const { count: c, error } = await q
    if (error) return null
    return typeof c === "number" ? c : null
  } catch {
    return null
  }
}

export async function countUserData(client: SupabaseClient<any, any, any>, userId: string): Promise<UserDataCounts> {
  const [plans, comments, saves, activity, alerts] = await Promise.all([
    count(client, "itineraries", "user_id", userId),
    count(client, "comments", "user_id", userId),
    count(client, "saved_itineraries", "user_id", userId),
    count(client, "user_interactions", "user_id", userId),
    count(client, "notifications", "user_id", userId),
  ])
  return { plans, comments, saves, activity, alerts }
}

const sum = (...xs: Array<number | null>) => (xs.some((x) => x === null) ? null : xs.reduce<number>((a, b) => a + (b as number), 0))

export async function countTripData(client: SupabaseClient<any, any, any>, tripId: string): Promise<TripDataCounts> {
  const [stops, attendees, guestAnswers, comments, photos, expenses, packing, saves, copies] = await Promise.all([
    count(client, "activities", "itinerary_id", tripId),
    count(client, "itinerary_attendees", "itinerary_id", tripId),
    count(client, "guest_rsvps", "itinerary_id", tripId),
    count(client, "comments", "itinerary_id", tripId),
    count(client, "event_photos", "itinerary_id", tripId),
    count(client, "expenses", "itinerary_id", tripId),
    count(client, "packing_items", "itinerary_id", tripId),
    count(client, "saved_itineraries", "itinerary_id", tripId),
    count(client, "itineraries", "stolen_from_id", tripId),
  ])
  return { stops, answers: sum(attendees, guestAnswers), comments, photos, expenses, packing, saves, copies }
}
