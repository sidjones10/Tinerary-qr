/**
 * Story 81: admins see an email address only when they ask for it.
 *
 * Every admin page shows a masked address ("d•••@utsa.edu"). The full
 * address comes only from POST /api/admin/reveal-email, which writes the
 * reveal to the audit log first. Masking happens on the server (in the
 * admin API routes and in the admin_profiles / admin_email_logs views, see
 * migration 118), so the full address is never in the page or the JSON.
 */

const DOT = "•••"

// Loose on purpose: anything shaped like an address gets masked.
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g

/** "dani@utsa.edu" -> "d•••@utsa.edu". Keeps the domain, which is what the job needs. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return ""
  const at = email.lastIndexOf("@")
  if (at < 1) return DOT
  return email[0] + DOT + email.slice(at)
}

/** True when the text is already masked (or empty), so nothing needs hiding. */
export function isMasked(email: string | null | undefined): boolean {
  return !email || email.includes(DOT)
}

/**
 * Copy of `value` with every email address in every string masked, however
 * deep. Admin API routes pass their whole response through this, so a name
 * that fell back to an email, a joined profile or a log payload can't leak.
 */
export function maskEmailsDeep<T>(value: T): T {
  if (typeof value === "string") {
    return value.replace(EMAIL_IN_TEXT, (m) => maskEmail(m)) as unknown as T
  }
  if (Array.isArray(value)) return value.map((v) => maskEmailsDeep(v)) as unknown as T
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = maskEmailsDeep(v)
    return out as T
  }
  return value
}
