/**
 * Story 102: "stay signed in on this device" is on by default. Someone who
 * says "this is a shared device" is signed in for this browser session only:
 * the sign-in cookies are written without an expiry, so they go when the
 * browser closes.
 *
 * SHARED_COOKIE is itself a session cookie. While it is there, every
 * renewal of the sign-in (the proxy, server routes) writes session cookies
 * too, so the sign-in never turns into a lasting one.
 */

export const SHARED_COOKIE = "tinerary-shared-device"

type CookieOptions = Record<string, unknown> & { maxAge?: number; expires?: unknown }

/** The same cookie options with no lifetime: a session cookie. */
export function sessionOnly<T extends CookieOptions>(options: T): Omit<T, "maxAge" | "expires"> {
  const { maxAge: _maxAge, expires: _expires, ...rest } = options
  return rest
}

/** Cookie options for this request: session-only when the device is shared. */
export function cookieOptionsFor<T extends CookieOptions>(shared: boolean, options: T): T | Omit<T, "maxAge" | "expires"> {
  return shared ? sessionOnly(options) : options
}

/** Copy for the switch on the email steps and the sign-in link form. */
export const SHARED_SWITCH_LABEL = "this is a shared device"
export const SHARED_SWITCH_HINT = "you’ll stay signed in on this device. on a shared one, you’re signed out when the browser closes."
