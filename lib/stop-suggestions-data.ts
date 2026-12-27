import { toDiscoverCard, type DiscoverCardData } from "@/lib/discover"
import { getGuestToken } from "@/lib/guest-identity"
import type { SuggestedStopRow } from "@/lib/stop-suggestions"
import { createClient } from "@/lib/supabase/client"
import { localToday } from "@/lib/trip-dates"

const PAGE = 200
const MAX_PAGES = 5

/** Every plan on discover, in its order. `all` is false when there were too many to read. */
export async function fetchPublicPlans(): Promise<{ cards: DiscoverCardData[]; all: boolean }> {
  const cards: DiscoverCardData[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await createClient().rpc("discover_cards", { p_ids: null, p_limit: PAGE, p_offset: page * PAGE, p_today: localToday() })
    if (error) throw error
    const rows = Array.isArray(data) ? data : []
    cards.push(...rows.map(toDiscoverCard))
    if (rows.length < PAGE) return { cards, all: true }
  }
  return { cards, all: false }
}

/** The stops of these plans that are public right now, with a score each. */
export async function fetchSuggestedStops(ids: string[]): Promise<SuggestedStopRow[]> {
  const p_ids = ids.slice(0, PAGE)
  const ranked = await createClient().rpc("ranked_stops", { p_ids, p_visitor_id: getGuestToken() })
  // If they can't be scored they can still be suggested.
  const { data, error } = ranked.error ? await createClient().rpc("suggested_stops", { p_ids }) : ranked
  if (error) throw error
  return Array.isArray(data) ? data : []
}

/** Counted for the admin page. A failure is swallowed. */
export function logSuggestedStops(event: "shown" | "added", from: string | null = null): void {
  try {
    void createClient()
      .rpc("log_suggested_stops", { p_event: event, p_from: from, p_visitor_id: getGuestToken() })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}

const HIDDEN_KEY = "stop_suggestions_hidden"

/** Hidden or not, remembered on the device and, signed in, on the account. */
export function suggestionsHidden(user: { user_metadata?: Record<string, unknown> } | null): boolean {
  const onAccount = user?.user_metadata?.[HIDDEN_KEY]
  if (typeof onAccount === "boolean") return onAccount
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1"
  } catch {
    return false
  }
}

export function rememberSuggestionsHidden(hidden: boolean, signedIn: boolean): void {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? "1" : "0")
  } catch {
    // Private mode: open again next visit, nothing worse.
  }
  if (!signedIn) return
  void createClient()
    .auth.updateUser({ data: { [HIDDEN_KEY]: hidden } })
    .then(
      () => undefined,
      () => undefined,
    )
}
