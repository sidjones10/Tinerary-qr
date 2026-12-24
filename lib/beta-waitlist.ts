/**
 * Cleaning for the beta waitlist form (app/waitlist, POST /api/beta-waitlist).
 * The same rules are enforced again by the table's CHECK constraints
 * (migration 137), so a row that gets past here still can't be malformed.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** "@Some.Name", "instagram.com/some.name/" or "some.name" -> "some.name". Null when empty. */
export function cleanInstagramHandle(raw: unknown): string | null | "invalid" {
  if (typeof raw !== "string") return null
  let value = raw.trim().toLowerCase()
  if (!value) return null
  value = value.replace(/^https?:\/\//, "").replace(/^(www\.)?instagram\.com\//, "")
  value = value.replace(/^@/, "").replace(/[/?#].*$/, "")
  if (!/^[a-z0-9._]{1,30}$/.test(value)) return "invalid"
  return value
}

/** Trimmed, inner whitespace collapsed, at most 80 characters. Null when empty. */
export function cleanCity(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const value = raw.trim().replace(/\s+/g, " ").slice(0, 80)
  return value || null
}

/** "waitlist:ig-bio" -> "ig-bio", the tag from the link; a visit with no tag has none. */
export function waitlistSourceLabel(source: string | null | undefined): string {
  return source?.replace(/^waitlist:?/, "") || "no tag"
}
