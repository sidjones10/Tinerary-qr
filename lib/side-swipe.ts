/**
 * Story 107: a sideways swipe on a discover card goes one step further in:
 * the plan's photos (full screen only), its plan card, its place (place
 * mode), then the plan's page. A swipe the other way goes back one step.
 * The pure rules, so the feed, full screen, the keys and the tests agree.
 *
 * "left" is a finger moving left (the → key does the same); "right" is a
 * finger moving right (the ← key).
 */

/** How far a finger has to move sideways to count. */
export const SWIPE_MIN = 60
/** How much more sideways than up or down a swipe has to be. */
export const SWIPE_RATIO = 1.5
/** A touch that starts this close to the screen's left or right edge is the phone's own back gesture. */
export const EDGE = 24
/** How far a finger moves before it is decided whether it is going sideways or up and down. */
export const LOCK_AFTER = 10

export type SwipeDirection = "left" | "right"
/** A step this story adds. Moving between a plan's own panels is the browser's own scrolling. */
export type SideStep = "enter_place" | "open" | "leave_place"
/** How someone went into place mode. */
export type PlaceSource = "swipe" | "key" | "button" | "place_name" | "chip"

/** Clearly more sideways than up or down, and far enough. */
export function isSideways(dx: number, dy: number): boolean {
  return Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) >= Math.abs(dy) * SWIPE_RATIO
}

/** Whether a touch started where the phone's own back gesture lives. */
export function nearEdge(x: number, width: number): boolean {
  return x < EDGE || x > width - EDGE
}

/**
 * After the finger has moved a little: "x" when it is going sideways, "y"
 * when up and down (a scroll, even one that drifts), null until it is clear.
 */
export function lockAxis(dx: number, dy: number): "x" | "y" | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_AFTER) return null
  return Math.abs(dx) >= Math.abs(dy) * SWIPE_RATIO ? "x" : "y"
}

/**
 * Standard discover. In the everything feed a swipe left enters the card's
 * place, or opens the plan when its place has no other plans. In place mode
 * a swipe left opens the plan and a swipe right goes back to everything.
 */
export function standardStep(dir: SwipeDirection, state: { inPlace: boolean; others: number }): SideStep | null {
  if (dir === "right") return state.inPlace ? "leave_place" : null
  if (state.inPlace || state.others <= 0) return "open"
  return "enter_place"
}

/**
 * Full screen. `at` is the panel on screen (0 is the first photo) of
 * `count`; the last is the plan card (or the one gradient panel). "panel"
 * means the browser scrolls to the next panel itself. Past the plan card: the
 * place (when there are other plans there and not already in it), then open.
 *
 * In place mode the plan it was entered from opens on its plan card, so a
 * swipe right there goes back out of the place. On the other plans a swipe
 * right on the first panel does.
 */
export function fullStep(
  dir: SwipeDirection,
  state: { at: number; count: number; inPlace: boolean; others: number; entered: boolean },
): SideStep | "panel" | null {
  const last = Math.max(0, state.count - 1)
  if (dir === "left") {
    if (state.at < last) return "panel"
    return state.inPlace || state.others <= 0 ? "open" : "enter_place"
  }
  if (state.inPlace && (state.entered ? state.at === last : state.at === 0)) return "leave_place"
  return state.at > 0 ? "panel" : null
}

/** Whether full screen's dots end with the small pin for the place step. */
export function showsPlaceStep(state: { inPlace: boolean; others: number }): boolean {
  return !state.inPlace && state.others > 0
}

/**
 * Every stop a run of left swipes passes through in full screen, from the
 * first panel: "photo" for each photo, "plan" for the plan card, then
 * "place" when there is a place step, then "open". For the tests and the dots.
 */
export function fullSequence(state: { photos: number; inPlace: boolean; others: number }): Array<"photo" | "plan" | "place" | "open"> {
  return [
    ...Array.from({ length: state.photos }, () => "photo" as const),
    "plan" as const,
    ...(showsPlaceStep(state) ? ["place" as const] : []),
    "open" as const,
  ]
}

/** Remembered on the way to a plan's page, so coming back lands on its plan card. */
export const PLAN_PANEL_KEY = "discover_plan_panel"
/** Remembered when a swipe or → opened a plan, so a swipe right on its page goes back. */
export const SWIPE_OPENED_KEY = "discover_swipe_opened"
/** Story 107's first-time hint, once per person, ever. */
export const SWIPE_HINT_KEY = "discover_swipe_hint_seen"

/** "swipe left for more lisbon" */
export function swipeHintText(label: string): string {
  return `swipe left for more ${label}`
}

/** A note in this tab's storage that expires: the id it was about, if still fresh. */
export function readFresh(store: Pick<Storage, "getItem"> | null | undefined, key: string, now = Date.now(), maxAgeMs = 30 * 60_000): string | null {
  try {
    const saved = JSON.parse(store?.getItem(key) ?? "null") as { id?: string; at?: number } | null
    if (!saved?.id || typeof saved.at !== "number" || now - saved.at > maxAgeMs) return null
    return saved.id
  } catch {
    return null
  }
}

export function writeFresh(store: Pick<Storage, "setItem"> | null | undefined, key: string, id: string, now = Date.now()) {
  try {
    store?.setItem(key, JSON.stringify({ id, at: now }))
  } catch {
    // Storage off: coming back just starts on the first panel.
  }
}
