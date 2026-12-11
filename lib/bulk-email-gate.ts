/**
 * Pure checks for the bulk email confirm step (story 77). Kept apart from
 * lib/bulk-email so the admin page can import them without the mail client.
 */

/**
 * True only when the admin typed exactly the recipient count, as a string of
 * digits (surrounding spaces allowed, no leading zeros). Zero never matches:
 * there is nothing to confirm when nobody would receive it.
 */
export function confirmationMatches(typed: unknown, count: number): boolean {
  if (typeof typed !== "string" || !Number.isInteger(count) || count <= 0) return false
  const t = typed.trim()
  return /^[1-9]\d*$/.test(t) && Number(t) === count
}

/** Whether the admin page may enable "send". Every step must be complete. */
export function bulkSendReady(state: {
  previewed: boolean
  testSent: boolean
  dryRunCount: number | null
  typed: string
  sending: boolean
  /** Anything the server says still stops a send: the pause, no postal address (story 47). */
  blocked?: boolean
}): boolean {
  if (state.blocked) return false
  if (state.sending || !state.previewed || !state.testSent) return false
  if (state.dryRunCount == null) return false
  return confirmationMatches(state.typed, state.dryRunCount)
}
