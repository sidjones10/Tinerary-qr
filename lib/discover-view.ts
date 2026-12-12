/**
 * Story 101: discover has two views, "standard" and "full" (full screen).
 * They replace story 68b's plans / photos switch and story 93's rules for it.
 *
 * "standard" is the live discover feed, card as it was. "full" is one plan per
 * screen with the site header hidden: the owner's cover photos edge to edge,
 * then the plan card, or the pink-orange gradient when there are no photos.
 *
 * The address carries it as ?view=full, so a refresh stays in full screen and
 * a shared link opens that way. Standard opens by default. The person's last
 * choice is remembered: an account setting when signed in
 * (user_preferences.discover_view), on the device when not.
 */
import type { DiscoverCardData } from "@/lib/discover"

export type DiscoverView = "standard" | "full"

export const DEFAULT_VIEW: DiscoverView = "standard"

/** The URL parameter, and where the device keeps the choice. */
export const VIEW_PARAM = "view"
export const FULL_VALUE = "full"
export const DEVICE_KEY = "tinerary.discover-view"

/**
 * "full" and "standard". The two 68b values are read as "standard": the
 * photos view is gone, and nobody who picked it then is put into full screen
 * now without asking for it.
 */
export function parseView(value: unknown): DiscoverView | null {
  if (typeof value !== "string") return null
  const v = value.trim().toLowerCase()
  if (v === "full") return "full"
  if (v === "standard" || v === "plans" || v === "photos") return "standard"
  return null
}

/** A link wins (it is how the person was sent here), then the account, then the device. */
export function pickView(from: { url: DiscoverView | null; account: DiscoverView | null; device: DiscoverView | null }): DiscoverView {
  return from.url ?? from.account ?? from.device ?? DEFAULT_VIEW
}

/**
 * The query string with the view set. Every other parameter (place mode's
 * ?place=, for one) is kept. The standard view is left out of the link.
 */
export function withView(search: string, view: DiscoverView): string {
  const params = new URLSearchParams(search)
  if (view === DEFAULT_VIEW) params.delete(VIEW_PARAM)
  else params.set(VIEW_PARAM, FULL_VALUE)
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

/** The card's cover: the first cover photo (or a video's poster) when there is one. */
export function planCover(card: DiscoverCardData): string | null {
  const first = card.coverMedia?.[0]
  if (first) {
    const src = first.kind === "video" ? first.poster : first.url
    if (src) return src
  }
  return card.imageUrl
}
