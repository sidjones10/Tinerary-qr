/**
 * Story 68b: two ways to look at discover, "plans" and "photos".
 *
 * One feed, two card presentations. The data, the order, the filters, place
 * mode and every action are the same in both; only how a card is drawn
 * changes. "plans" is the current card and the default. "photos" is the
 * media-first card from the discover loop design (story 66).
 *
 * The choice is remembered per person: an account setting when signed in
 * (user_preferences.discover_view), on the device when not. A link carries it
 * as ?view=photos, so a shared link opens the same way.
 */
import type { DiscoverCardData } from "@/lib/discover"

export type DiscoverView = "plans" | "photos"

export const DEFAULT_VIEW: DiscoverView = "plans"

export const DISCOVER_VIEWS: { value: DiscoverView; label: string }[] = [
  { value: "plans", label: "plans" },
  { value: "photos", label: "photos" },
]

/** The URL parameter, and where the device keeps the choice. */
export const VIEW_PARAM = "view"
export const DEVICE_KEY = "tinerary.discover-view"

export function parseView(value: unknown): DiscoverView | null {
  if (typeof value !== "string") return null
  const v = value.trim().toLowerCase()
  return v === "plans" || v === "photos" ? v : null
}

/** A link wins (it is how the person was sent here), then the account, then the device. */
export function pickView(from: { url: DiscoverView | null; account: DiscoverView | null; device: DiscoverView | null }): DiscoverView {
  return from.url ?? from.account ?? from.device ?? DEFAULT_VIEW
}

/**
 * The query string with the view set. Every other parameter (place mode's
 * ?place=, for one) is kept. The default view is left out of the link.
 */
export function withView(search: string, view: DiscoverView): string {
  const params = new URLSearchParams(search)
  if (view === DEFAULT_VIEW) params.delete(VIEW_PARAM)
  else params.set(VIEW_PARAM, view)
  const out = params.toString()
  return out ? `?${out}` : ""
}

type Store = Pick<Storage, "getItem" | "setItem"> | null | undefined

export function readDeviceView(store: Store): DiscoverView | null {
  try {
    return parseView(store?.getItem(DEVICE_KEY))
  } catch {
    return null
  }
}

export function writeDeviceView(store: Store, view: DiscoverView): void {
  try {
    store?.setItem(DEVICE_KEY, view)
  } catch {
    // Private browsing or storage turned off: the URL still carries it.
  }
}

const hasMedia = (card: DiscoverCardData) => (card.coverMedia?.length ?? 0) > 0

/**
 * Which card a slide shows. In "photos" a plan with no cover media shows its
 * plan card, so the feed never has an empty panel.
 */
export function slideFor(view: DiscoverView, card: DiscoverCardData): "media" | "plan" {
  return view === "photos" && hasMedia(card) ? "media" : "plan"
}

/** The plans card's cover: the first cover photo (or a video's poster) when there is one. */
export function planCover(card: DiscoverCardData): string | null {
  const first = card.coverMedia?.[0]
  if (first) {
    const src = first.kind === "video" ? first.poster : first.url
    if (src) return src
  }
  return card.imageUrl
}

/** "3 photos", "1 photo", "1 video": the small label on a plans card with cover media. */
export function mediaLabel(card: DiscoverCardData): string | null {
  const media = card.coverMedia ?? []
  if (media.length === 0) return null
  if (media.some((m) => m.kind === "video")) return "1 video"
  return media.length === 1 ? "1 photo" : `${media.length} photos`
}

/**
 * Story 93: the switch only means something when there are photos to see.
 * Until at least this share of the plans on discover have cover photos, the
 * switch is hidden and everyone gets the plans view. Sid can change the
 * number on /admin/settings; it is kept in site_content under this key.
 */
export const PHOTOS_SWITCH_SETTING_KEY = "discover.photos_switch_min_percent"
export const DEFAULT_PHOTOS_SWITCH_MIN_PERCENT = 33

/** The stored number as a whole percent from 0 to 100, or the default when it is missing or not a number. */
export function parseSwitchPercent(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim().replace(/%$/, "")) : NaN
  if (!Number.isFinite(n)) return DEFAULT_PHOTOS_SWITCH_MIN_PERCENT
  return Math.min(100, Math.max(0, Math.round(n)))
}

/** How many of these plans have cover photos, as a percent (0 when there are none). */
export function coverPercent(cards: DiscoverCardData[]): number {
  if (cards.length === 0) return 0
  return (cards.filter(hasMedia).length / cards.length) * 100
}

/** Whether to show the plans / photos switch: some plan has photos and enough of them do. */
export function photosSwitchShown(cards: DiscoverCardData[], minPercent: number): boolean {
  if (!cards.some(hasMedia)) return false
  return coverPercent(cards) >= minPercent
}

/**
 * The order cards are drawn in. In "photos" the plans with cover photos come
 * first and the plans without sit after them, each group keeping the ranked
 * order. "plans" is the ranked order as it is.
 */
export function orderForView(view: DiscoverView, cards: DiscoverCardData[]): DiscoverCardData[] {
  if (view !== "photos") return cards
  return [...cards.filter(hasMedia), ...cards.filter((card) => !hasMedia(card))]
}

/**
 * Whether → does anything on this card, so the → hint is worth showing: the
 * card has photo panels to move through (photos view), or there are more
 * plans for its place.
 */
export function hasMoreSideways(view: DiscoverView, card: DiscoverCardData | undefined, morePlansForPlace: number): boolean {
  if (!card) return false
  return slideFor(view, card) === "media" || morePlansForPlace > 0
}
