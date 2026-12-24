/**
 * The admin area's private address.
 *
 * ADMIN_DOOR (a server-only environment variable) holds a long random word.
 * Opening /<that word> puts a cookie on the device and goes on to /admin.
 * Without the cookie, /admin and /api/admin answer as if they don't exist,
 * even to a signed-in admin. With it, admin status is still checked: the
 * address is an extra lock on top of the login, never instead of it.
 *
 * The repo is public, so the word itself must never be written here, in a
 * test, in a NEXT_PUBLIC_ variable or in anything sent to the browser.
 *
 * With ADMIN_DOOR missing or too short to be safe, only the cookie step is
 * skipped: /admin still answers to admins and nobody else.
 */
export const ADMIN_DOOR_COOKIE = "tinerary-desk"
export const ADMIN_DOOR_MAX_AGE = 60 * 60 * 24 * 30
export const MIN_DOOR_LENGTH = 16

/** The configured address without slashes, or null when there isn't a usable one. */
export function adminDoor(value: string | undefined = process.env.ADMIN_DOOR): string | null {
  const door = (value ?? "").trim().replace(/^\/+|\/+$/g, "")
  return door.length >= MIN_DOOR_LENGTH && /^[A-Za-z0-9_-]+$/.test(door) ? door : null
}

export function isAdminDoor(path: string, door: string | null = adminDoor()): boolean {
  return door !== null && path.replace(/\/+$/, "") === `/${door}`
}

export function isAdminPage(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/")
}

export function isAdminApi(path: string): boolean {
  return path === "/api/admin" || path.startsWith("/api/admin/")
}

/** What the cookie holds: a hash, so the cookie doesn't give the address away, and a new address ends old cookies. */
export async function doorCookieValue(door: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tinerary-admin-door:${door}`))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** True when this device came in through the private address, or none is set. */
export async function cameThroughDoor(cookie: string | undefined, door: string | null = adminDoor()): Promise<boolean> {
  if (door === null) return true
  return cookie === (await doorCookieValue(door))
}
