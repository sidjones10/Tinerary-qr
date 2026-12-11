/** Where "Steal this trip" points. The page there handles sign-up and the copy. */
export function stealHref(tripId: string) {
  return `/steal/${tripId}`
}

/** Sign-up that returns to the steal page, so the copy happens right after. */
export function stealSignupHref(tripId: string) {
  return `/auth?tab=signup&redirectTo=${encodeURIComponent(stealHref(tripId))}`
}

/** Only same-site paths are honoured as a post-auth destination. */
export function safeRedirectPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null
  return raw
}

/** "make another copy": the steal page again, asking for a new copy even though one exists. */
export function stealAgainHref(tripId: string) {
  return `${stealHref(tripId)}?again=1`
}

/**
 * What the steal page does first. Someone who already has a copy is asked
 * ("you already have a copy") unless they chose "make another copy".
 */
export function stealStep({ again, myCopyId }: { again: boolean; myCopyId: string | null }):
  | { ask: true; copyId: string }
  | { ask: false } {
  return !again && myCopyId ? { ask: true, copyId: myCopyId } : { ask: false }
}
