/**
 * A logged-out visitor's identity on this device: a random token (never
 * shown) and the first name they last typed. Kept in localStorage so a
 * response can be read back and changed later from the same device.
 */
const TOKEN_KEY = "tinerary_guest_token"
const NAME_KEY = "tinerary_guest_first_name"

function newToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID()
  // RFC 4122 v4 from getRandomValues, for older browsers.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** The device token, created on first use. Null when storage is unavailable. */
export function getGuestToken(): string | null {
  try {
    let token = localStorage.getItem(TOKEN_KEY)
    if (!token) {
      token = newToken()
      localStorage.setItem(TOKEN_KEY, token)
    }
    return token
  } catch {
    return null
  }
}

/** The device token if there is one. Never makes one. */
export function knownGuestToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function getGuestFirstName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? ""
  } catch {
    return ""
  }
}

export function rememberGuestFirstName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // Private mode: the response still saves, it just won't be prefilled.
  }
}

export type GuestResponse = "going" | "maybe" | "no"

export const GUEST_RESPONSES: { value: GuestResponse; label: string; done: string }[] = [
  { value: "going", label: "I'm in", done: "You're in" },
  { value: "maybe", label: "Maybe", done: "You're a maybe" },
  { value: "no", label: "Can't", done: "You can't make it" },
]

/** Spaces off both ends, and any run of whitespace inside becomes one space. */
export function tidyFirstName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim()
}

/** Tidied first name, or an error message to show inline. */
export function validateFirstName(raw: string): { name: string } | { error: string } {
  const name = tidyFirstName(raw)
  if (!name) return { error: "Add your first name so the organiser knows who's answering." }
  if (name.length > 40) return { error: "That name is too long. Keep it to 40 characters." }
  return { name }
}

/** What the database answers when a device or an address has sent too many answers. */
export const TOO_MANY_ANSWERS_CODE = "TR429"
export const TOO_MANY_ANSWERS = "that’s a lot of answers from here. wait a few minutes and try again."
