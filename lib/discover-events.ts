import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"
import type { PlaceSource } from "@/lib/side-swipe"

/**
 * Story 67: measuring the discover loop. How many visitors go into place
 * mode, how many plans they look at inside it, and steals that start inside
 * it versus in the everything feed. First-party only, written through
 * log_discover_event() (migration 128). Failures are swallowed: measuring
 * must never break the page.
 */
export type DiscoverEvent = "place_mode_entered" | "place_plan_viewed" | "discover_steal"

export function logDiscoverEvent(
  eventType: DiscoverEvent,
  tripId: string,
  place: string | null,
  view: string | null = null,
  visit: string | null = null,
  source: PlaceSource | null = null,
) {
  // Story 101: a steal carries the discover visit it started in (migration 134).
  const args: Record<string, unknown> = {
    p_event_type: eventType,
    p_itinerary_id: tripId,
    p_visitor_id: getGuestToken(),
    p_place_key: place,
    p_view: view,
  }
  if (visit) args.p_visit_id = visit
  // Story 107: how place mode was entered (migration 136).
  if (source) args.p_source = source
  sendDiscoverEvent(args)
}

/**
 * Writes one event through log_discover_event(). Until migration 136 is
 * live the database doesn't know p_source, so a call carrying it is sent
 * again without it: the event still counts, only how is lost.
 */
export function sendDiscoverEvent(args: Record<string, unknown>) {
  try {
    const client = createClient()
    void client
      .rpc("log_discover_event", args)
      .then(
        ({ error }) => {
          if (!error || !("p_source" in args)) return
          const { p_source: _dropped, ...rest } = args
          return client.rpc("log_discover_event", rest).then(
            () => undefined,
            () => undefined,
          )
        },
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
export function rememberDiscoverSteal(tripId: string, place: string | null, view: string | null = null, visit: string | null = null) {
  try {
    // Story 101: which view ("standard" or "full") and which visit the steal started in.
    sessionStorage.setItem(STEAL_KEY, JSON.stringify({ tripId, place, view, visit, at: Date.now() }))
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
    const saved = JSON.parse(raw) as { tripId?: string; place?: string | null; view?: string | null; visit?: string | null; at?: number }
    if (saved.tripId !== tripId || !saved.at || Date.now() - saved.at > 30 * 60_000) return
    logDiscoverEvent("discover_steal", tripId, saved.place ?? null, saved.view ?? null, saved.visit ?? null)
  } catch {
    // ignore
  }
}
