/**
 * Two-step sign-in: a password or an emailed link, then a six-digit code from
 * an authenticator app. Supabase writes "aal2" into the session once a code
 * has been entered; before that it is "aal1".
 *
 *   - Admin always needs the code. An admin who hasn't set it up is taken to
 *     set it up first.
 *   - Anyone else who turned it on is asked before their signed-in pages open,
 *     however they signed in.
 *
 * Enforced by proxy.ts for pages and /api/admin, and by is_admin() in the
 * database (migration 139).
 */
export const CODE_PAGE = "/auth/code"

/** The level a session token carries. Only for a token Supabase has already checked. */
export function tokenLevel(token: string | null | undefined): string {
  try {
    const part = (token ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
    return JSON.parse(atob(part)).aal === "aal2" ? "aal2" : "aal1"
  } catch {
    return "aal1"
  }
}

export interface FactorLike {
  status: string
}

/** True when this session still has to give a code before the page opens. */
export function needsCode({ level, factors, admin }: { level: string | null; factors?: FactorLike[] | null; admin: boolean }): boolean {
  if (level === "aal2") return false
  return admin || (factors ?? []).some((factor) => factor.status === "verified")
}

export function codeHref(next: string): string {
  return `${CODE_PAGE}?next=${encodeURIComponent(next)}`
}
