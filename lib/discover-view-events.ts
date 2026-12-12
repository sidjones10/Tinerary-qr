import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"
import type { DiscoverView } from "@/lib/discover-view"

/**
 * Story 68b measuring, per view: cards seen, opens, saves, steals, and view
 * switches. Written to discover_events (story 67's table) with its `view`
 * column. Like the growth log, a failure is swallowed: measuring must never
 * break the page.
 */
/** Steals are logged by story 67's rememberDiscoverSteal(), with the view, once the copy exists. */
export type DiscoverViewEvent = "card_seen" | "card_opened" | "card_saved" | "view_switched"

/** One "seen" per card per view per page visit; the database also keeps one per half hour. */
const seen = new Set<string>()

export function logDiscoverViewEvent(eventType: DiscoverViewEvent, view: DiscoverView, tripId: string | null) {
  if (eventType === "card_seen" && tripId) {
    const key = `${view}:${tripId}`
    if (seen.has(key)) return
    seen.add(key)
  }
  try {
    void createClient()
      .rpc("log_discover_event", {
        p_event_type: eventType,
        p_itinerary_id: tripId,
        p_visitor_id: getGuestToken(),
        p_place_key: null,
        p_view: view,
      })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}
