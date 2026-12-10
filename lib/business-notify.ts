// "tell me when it's ready" on the business tab. The choice lives beside the
// person's other business preferences and never replaces them.

export const BUSINESS_SOON_NOTE = "coming soon. everyone is on a personal account for now."
export const NOTIFY_LABEL = "tell me when it's ready"
export const NOTIFY_HINT = "one email to the address on your account when business accounts open. nothing else."
export const NOTIFY_SAVED = "saved. we'll email you when it's ready."
export const NOTIFY_OFF = "ok. we won't email you about this."
export const NOTIFY_ERROR = "that didn't save. try again."

type Prefs = Record<string, unknown>

const asPrefs = (value: unknown): Prefs => (value && typeof value === "object" && !Array.isArray(value) ? (value as Prefs) : {})

/** Whether the person asked to be told. Anything but a stored `true` is no. */
export function wantsBusinessNotice(prefs: unknown): boolean {
  return asPrefs(prefs).notifyWhenReady === true
}

/** The stored preferences with the choice set and everything else as it was. */
export function withBusinessNotice(prefs: unknown, on: boolean, now: Date = new Date()): Prefs {
  const next: Prefs = { ...asPrefs(prefs), notifyWhenReady: on }
  if (on) next.notifyAskedAt = now.toISOString()
  else delete next.notifyAskedAt
  return next
}
