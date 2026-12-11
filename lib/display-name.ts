/**
 * Story 70: a name is never built from an email address.
 *
 * A person's name is what they typed when asked "what should your friends
 * call you?". Until they have typed one, the interface says "someone". Nothing
 * here, or anywhere else, turns an email address into a name or a handle.
 */

/** What the interface shows for a person who has not given a name yet. */
export const NO_NAME = "someone"

/** The question, and the one button, of the name step. */
export const NAME_STEP = {
  question: "what should your friends call you?",
  save: "save",
  empty: "type the name your friends know you by.",
  failed: "that didn’t save. try again.",
} as const

/** The part of an email address before the "@", lowercased. "" when there is none. */
function handleOf(email?: string | null): string {
  const at = (email ?? "").indexOf("@")
  return at > 0 ? (email as string).slice(0, at).trim().toLowerCase() : ""
}

/**
 * True when `value` is what the old sign-up code made out of `email`: the
 * address itself, the part before the "@", or that part with "_" and eight
 * characters of the account id on the end ("qa-test-dani_cffaf7ad").
 */
export function isFromEmail(value?: string | null, email?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase()
  if (!v) return false
  if (v.includes("@")) return true
  const handle = handleOf(email)
  if (!handle) return false
  if (v === handle) return true
  return v.startsWith(handle) && /^_[0-9a-f]{8}$/.test(v.slice(handle.length))
}

/** Whether to ask this person for their name: they have none, or theirs was made from their email. */
export function needsName(name?: string | null, email?: string | null): boolean {
  return !(name ?? "").trim() || isFromEmail(name, email)
}

/** The name to show for a person: what they typed, or "someone". Never an email address. */
export function shownName(person?: { name?: string | null; username?: string | null } | null): string {
  const name = (person?.name ?? "").trim()
  if (name && !name.includes("@")) return name
  const handle = (person?.username ?? "").trim()
  if (handle && !handle.includes("@")) return handle
  return NO_NAME
}
