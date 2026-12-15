import { sendDiscoverEvent } from "@/lib/discover-events"
import { getGuestToken } from "@/lib/guest-identity"
import type { DiscoverView } from "@/lib/discover-view"

/**
 * Story 101 measuring, per view ("standard" and "full"): discover visits,
 * visits that enter full screen, plans seen, opens, saves and steals.
 * Written to discover_events (story 67's table) with its `view` column and,
 * from migration 134, a visit id. Like the growth log, a failure is
 * swallowed: measuring must never break the page. Before migration 134 is
 * applied the database ignores the two new views, so nothing is written.
 */
/** Steals are logged by story 67's rememberDiscoverSteal(), with the view, once the copy exists. */
export type DiscoverViewEvent = "card_seen" | "card_opened" | "card_saved" | "visit_started" | "full_screen_entered"

const VISIT_KEY = "tinerary.discover-visit"
/** Half an hour away from discover ends a visit. */
export const VISIT_GAP_MS = 30 * 60_000

type Store = Pick<Storage, "getItem" | "setItem"> | null | undefined

function newId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16))
  }
}

/**
 * This device's current discover visit: { id, fresh }. `fresh` is true the
 * first time a visit is asked for (a new one starts after VISIT_GAP_MS away).
 * Each call keeps the visit alive.
 */
export function currentVisit(store: Store, now = Date.now(), makeId = newId): { id: string; fresh: boolean } {
  let saved: { id?: string; at?: number } | null = null
  try {
    saved = JSON.parse(store?.getItem(VISIT_KEY) ?? "null")
  } catch {
    saved = null
  }
  const alive = !!saved?.id && typeof saved.at === "number" && now - saved.at < VISIT_GAP_MS
  const id = alive ? saved!.id! : makeId()
  try {
    store?.setItem(VISIT_KEY, JSON.stringify({ id, at: now }))
  } catch {
    // Storage off: every page load is its own visit.
  }
  return { id, fresh: !alive }
}

const store = () => (typeof window === "undefined" ? null : window.sessionStorage)

/** The id to send with an event; keeps the visit alive. */
export function visitId(): string {
  return currentVisit(store()).id
}

/** One "seen" per plan per view per page visit; the database also keeps one per half hour. */
const seen = new Set<string>()
/** One "entered full screen" per visit is enough to count the visit. */
const entered = new Set<string>()

/** `source` is story 107's: "swipe" when the last swipe (or the → key) opened the plan. */
export function logDiscoverViewEvent(eventType: DiscoverViewEvent, view: DiscoverView, tripId: string | null, source: "swipe" | "key" | null = null) {
  const visit = currentVisit(store())
  if (eventType === "card_seen" && tripId) {
    const key = `${view}:${tripId}`
    if (seen.has(key)) return
    seen.add(key)
  }
  if (eventType === "full_screen_entered") {
    if (entered.has(visit.id)) return
    entered.add(visit.id)
  }
  send(eventType, view, tripId, visit.id, source)
}

/** Once per visit, when discover opens: counts the visit in the view it opened in. */
export function startDiscoverVisit(view: DiscoverView) {
  const visit = currentVisit(store())
  if (visit.fresh) send("visit_started", view, null, visit.id)
  if (view === "full") logDiscoverViewEvent("full_screen_entered", view, null)
}

function send(eventType: DiscoverViewEvent, view: DiscoverView, tripId: string | null, visit: string, source: string | null = null) {
  const args: Record<string, unknown> = {
    p_event_type: eventType,
    p_itinerary_id: tripId,
    p_visitor_id: getGuestToken(),
    p_place_key: null,
    p_view: view,
    p_visit_id: visit,
  }
  if (source) args.p_source = source
  sendDiscoverEvent(args)
}
