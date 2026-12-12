import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"

/**
 * Story 67: measuring the discover loop. How many visitors go into place
 * mode, how many plans they look at inside it, and steals that start inside
 * it versus in the everything feed. First-party only, written through
 * log_discover_event() (migration 128). Failures are swallowed: measuring
 * must never break the page.
 */
export type DiscoverEvent = "place_mode_entered" | "place_plan_viewed" | "discover_steal"

export function logDiscoverEvent(eventType: DiscoverEvent, tripId: string, place: string | null, view: string | null = null) {
  try {
    void createClient()
      .rpc("log_discover_event", {
        p_event_type: eventType,
        p_itinerary_id: tripId,
        p_visitor_id: getGuestToken(),
        p_place_key: place,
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

const STEAL_KEY = "discover_steal_from"

/**
 * "steal this" was tapped on discover. The copy is made on the steal page
 * (after a sign-up, sometimes), so remember where it started until then.
 */
export function rememberDiscoverSteal(tripId: string, place: string | null, view: string | null = null) {
  try {
    // Story 68b: which view ("plans" or "photos") the steal started in.
    sessionStorage.setItem(STEAL_KEY, JSON.stringify({ tripId, place, view, at: Date.now() }))
  } catch {
    // Storage can be unavailable; the steal still happens, just unmeasured.
  }
}

/** On the steal page, once the copy exists: log it if it started on discover. */
export function logDiscoverStealIfFromDiscover(tripId: string) {
  try {
    const raw = sessionStorage.getItem(STEAL_KEY)
    if (!raw) return
    sessionStorage.removeItem(STEAL_KEY)
    const saved = JSON.parse(raw) as { tripId?: string; place?: string | null; view?: string | null; at?: number }
    if (saved.tripId !== tripId || !saved.at || Date.now() - saved.at > 30 * 60_000) return
    logDiscoverEvent("discover_steal", tripId, saved.place ?? null, saved.view ?? null)
  } catch {
    // ignore
  }
}
