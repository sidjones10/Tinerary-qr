/**
 * Who made a trip, as the trip page may show it.
 *
 * The page never reads the owner's profile row. It asks the database function
 * trip_owner_card(), which answers only for a trip the viewer may open, and
 * only with a display name, a photo and whether the profile page may be opened.
 */
export interface TripOwner {
  name: string | null
  avatar_url: string | null
  /** False when the owner keeps their profile private or followers-only from this viewer. */
  profile_open: boolean
}

/** The only keys an owner card carries. */
export const TRIP_OWNER_FIELDS = ["name", "avatar_url", "profile_open"] as const

/** What trip_owner_card() returned, cut down to the fields the page may hold. */
export function toTripOwner(data: unknown): TripOwner | null {
  const row: any = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== "object") return null
  return {
    name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : null,
    avatar_url: typeof row.avatar_url === "string" && row.avatar_url ? row.avatar_url : null,
    profile_open: row.profile_open !== false,
  }
}

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>
}

/** The owner of one trip. Null when the trip is not this viewer's to open, or the read failed. */
export async function fetchTripOwner(supabase: RpcClient, tripId: string): Promise<TripOwner | null> {
  try {
    const { data, error } = await supabase.rpc("trip_owner_card", { p_trip_id: tripId })
    return error ? null : toTripOwner(data)
  } catch {
    return null
  }
}

/** Where "made by" links to: the owner's profile, or nowhere when that profile is not open. */
export function madeByHref(userId: string | null | undefined, profileOpen: boolean | null | undefined): string | null {
  return userId && profileOpen !== false ? `/user/${userId}` : null
}
