import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"
import type { GroupChatSurface } from "@/lib/group-chat"

/**
 * First-party growth logging. Only the events the browser alone knows
 * about are sent from here; guest RSVPs, saves, steals and referred sign-ups
 * are recorded by database triggers. Failures are swallowed: measuring must
 * never break the page.
 */
export type ClientGrowthEvent = "share_tapped" | "link_opened_logged_out" | "steal_tapped"

export function logGrowthEvent(eventType: ClientGrowthEvent, tripId: string, options: { viaShareLink?: boolean } = {}) {
  try {
    const supabase = createClient()
    const base = { p_event_type: eventType, p_itinerary_id: tripId, p_visitor_id: getGuestToken() }
    const args = typeof options.viaShareLink === "boolean" ? { ...base, p_via_share_link: options.viaShareLink } : base
    void supabase.rpc("log_growth_event", args).then(
      ({ error }) => {
        // Before migration 119 reaches the database the function has no
        // p_via_share_link. Log the open without the mark rather than lose it.
        if (error && args !== base && (error.code === "PGRST202" || /p_via_share_link|function/i.test(error.message ?? ""))) {
          void supabase.rpc("log_growth_event", base).then(
            () => undefined,
            () => undefined,
          )
        }
      },
      () => undefined,
    )
  } catch {
    // ignore
  }
}

/**
 * Story 114: a tap on "send to the group chat", by where the button was. Home
 * may send no plan. Before migration 142 the function is missing and the tap
 * goes uncounted. The message itself is never sent here.
 */
export function logGroupChatTap(surface: GroupChatSurface, tripId: string | null) {
  try {
    void createClient()
      .rpc("log_group_chat_tap", { p_surface: surface, p_itinerary_id: tripId, p_visitor_id: getGuestToken() })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}

/**
 * Adds one to the trip's share count. Works signed in or out. Like the event
 * log above, a failure is swallowed.
 */
export function countShare(tripId: string) {
  try {
    void createClient()
      .rpc("increment_share_count", { itinerary_id: tripId })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}

export const GROWTH_EVENT_LABELS: Record<string, string> = {
  share_tapped: "Share taps",
  link_opened_logged_out: "Logged-out opens",
  guest_rsvp: "Guest RSVPs",
  trip_saved: "Saves",
  trip_stolen: "Steals",
  signup_referred: "Referred sign-ups",
}

export const GROWTH_EVENT_ORDER = Object.keys(GROWTH_EVENT_LABELS)

export interface WeeklyRow {
  week_start: string
  event_type: string
  total: number
}

/** Pivot (week, type, total) rows into one row per week, newest first. */
export function pivotWeekly(rows: WeeklyRow[]): { week: string; counts: Record<string, number> }[] {
  const byWeek = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const counts = byWeek.get(row.week_start) ?? {}
    counts[row.event_type] = (counts[row.event_type] ?? 0) + Number(row.total)
    byWeek.set(row.week_start, counts)
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([week, counts]) => ({ week, counts }))
}
