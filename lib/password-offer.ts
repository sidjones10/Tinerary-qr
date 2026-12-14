/**
 * Story 102: after someone signs in by emailed link for the second time,
 * offer once to set a password, so they can skip the email next time. Never
 * required.
 *
 * Counted in app_metadata (only the server can write it):
 *   link_sign_ins     emailed links opened (app/auth/confirm)
 *   password_offered  the offer was shown and answered ("set" or "not now")
 *   password_set      a password was set from the offer or a reset
 * Only accounts made without a password (user_metadata.signup "send-link":
 * add people, just save it, save, steal) are asked.
 */

interface AccountLike {
  user_metadata?: Record<string, unknown> | null
  app_metadata?: Record<string, unknown> | null
}

export const PASSWORD_OFFER_TITLE = "set a password so you can skip the email next time"

export function offersPassword(user: AccountLike | null | undefined): boolean {
  if (!user) return false
  const app = user.app_metadata || {}
  if (user.user_metadata?.signup !== "send-link") return false
  if (app.password_offered === true || app.password_set === true) return false
  return Number(app.link_sign_ins || 0) >= 2
}
