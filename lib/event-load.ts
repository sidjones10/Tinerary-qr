/**
 * Reading the one row behind /event/[id].
 *
 * Row-level security hides a row rather than refusing it: a trip that is not
 * shared simply comes back as no row. The owner's profile setting plays no
 * part: a trip's own visibility decides who can open it. That is "not found" to the visitor, never an error, and no
 * database message is ever passed on to the page.
 */

import { fetchTripOwner } from "@/lib/trip-owner"

/** No row came back: the trip does not exist or this viewer may not see it. */
export class TripNotFoundError extends Error {
  constructor() {
    super("Trip not found")
    this.name = "TripNotFoundError"
  }
}

/** The only text the page shows when loading fails for any other reason. */
export const TRIP_LOAD_FAILED_MESSAGE = "We couldn't load this trip. Please try again."

/** A failure whose message is safe to show to a visitor. */
export class TripLoadError extends Error {
  constructor() {
    super(TRIP_LOAD_FAILED_MESSAGE)
    this.name = "TripLoadError"
  }
}

export const EVENT_PAGE_SELECT = `
        *,
        metrics:itinerary_metrics(
          like_count,
          comment_count,
          save_count,
          view_count
        )
      `

interface RowQuery {
  from(table: string): any
  rpc?(name: string, args: Record<string, unknown>): any
}

/**
 * The trip row with its counts and, as `owner`, the display name and photo of
 * whoever made it (never their profile row), or a thrown TripNotFoundError /
 * TripLoadError. The database's own error is logged, not rethrown.
 */
export async function loadTripRow(supabase: RowQuery, id: string): Promise<any> {
  const { data, error } = await supabase
    .from("itineraries")
    .select(EVENT_PAGE_SELECT)
    .eq("id", id)
    .maybeSingle()

  if (error) {
    console.error("Error fetching trip:", error)
    throw new TripLoadError()
  }
  if (!data) throw new TripNotFoundError()
  if (typeof supabase.rpc !== "function") return data
  return { ...data, owner: await fetchTripOwner(supabase as any, id) }
}

/** What the page's error state may say for a caught failure. */
export function tripLoadMessage(err: unknown): string {
  return err instanceof TripLoadError ? err.message : TRIP_LOAD_FAILED_MESSAGE
}
