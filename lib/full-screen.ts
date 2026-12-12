/**
 * Story 101: discover's full-screen mode. The pure rules, so the screen, the
 * hints and the tests agree.
 */
import { coverPanels, type CoverMedia } from "@/lib/cover-media"
import { cardDates, placeWord, type DiscoverCardData } from "@/lib/discover"
import { hasTripDate } from "@/lib/trip-dates"
import { tripDayCount } from "@/lib/trip-page"

export type FullPanel =
  | { type: "photo"; media: CoverMedia; index: number; label: string }
  | { type: "plan"; index: number; label: string }
  | { type: "gradient"; index: number; label: string }

/**
 * Left to right: each cover photo, then the plan card (story 87). A plan with
 * no cover photo is one panel: the pink-orange gradient with the place large.
 */
export function fullPanels(card: Pick<DiscoverCardData, "coverMedia" | "kind">): FullPanel[] {
  const panels = coverPanels(card.coverMedia, card.kind)
  if (panels.length === 1) return [{ type: "gradient", index: 0, label: `the ${card.kind}` }]
  return panels.map((p) => (p.type === "media" ? { type: "photo", media: p.media, index: p.index, label: p.label } : { type: "plan", index: p.index, label: p.label }))
}

/** "new orleans · 3 days" for a trip with dates; an event (or a trip with no dates) gets its date instead. */
export function placeLengthParts(card: Pick<DiscoverCardData, "location" | "kind" | "startDate" | "endDate" | "dateTbd">): { place: string; length: string } {
  const place = placeWord(card.location)
  const days = card.kind === "trip" && hasTripDate(card.startDate, card.dateTbd) ? tripDayCount(card.startDate, card.endDate) : null
  const length = days ? `${days} ${days === 1 ? "day" : "days"}` : cardDates(card)
  return { place, length }
}

/**
 * What a finger pulling down does. Pulling down from the first plan, or
 * anywhere by the handle at the top, leaves full screen. Anywhere else the
 * feed's own scrolling has already gone to the plan before; nothing more.
 */
export const PULL_TO_LEAVE = 80
export function pullLeaves(input: { fromHandle: boolean; startedAtTop: boolean; dx: number; dy: number }): boolean {
  const { fromHandle, startedAtTop, dx, dy } = input
  if (dy < PULL_TO_LEAVE || Math.abs(dx) > dy) return false
  return fromHandle || startedAtTop
}

/**
 * The large place name on a gradient screen: as big as fits, two lines at
 * most. `fits(size)` says whether the name fits at that size (measured by the
 * caller). Whole pixels, between `min` and `max`.
 */
export function fitSize(fits: (size: number) => boolean, max = 76, min = 24): number {
  if (fits(max)) return max
  let lo = min
  let hi = max
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** Story 101's hint, once per person, ever: separate from story 67's two-ways hint. */
export const FULL_HINT_KEY = "discover_full_hint_seen"
