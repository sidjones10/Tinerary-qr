/**
 * Remembering where a visitor was in the discovery feed.
 *
 * The feed is a scroll container inside the page, so the browser's own scroll
 * restoration does not bring it back after "View Trip" -> Back. The feed
 * stores the id of the trip that was opened; when it next mounts it scrolls
 * to that trip and clears the marker.
 */
export const FEED_RETURN_KEY = "discover_feed_return_to"

export function rememberFeedPosition(itemId: string) {
  try {
    sessionStorage.setItem(FEED_RETURN_KEY, itemId)
  } catch {
    // Storage can be unavailable (private mode); losing the position is fine.
  }
}

export function takeFeedPosition(): string | null {
  try {
    const id = sessionStorage.getItem(FEED_RETURN_KEY)
    if (id) sessionStorage.removeItem(FEED_RETURN_KEY)
    return id
  } catch {
    return null
  }
}
