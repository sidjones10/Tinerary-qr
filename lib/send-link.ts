/**
 * "Send the link" for someone who is not signed in: one field, an email
 * address. No password, no date of birth, no checkboxes.
 *
 *   a new address       an account is made, they are signed in there and
 *                       then, and the plan is sent. An email follows with a
 *                       link that signs them in again later, on any device.
 *   an address with an  nobody is signed in on the say-so of a typed address.
 *   account already     The plan is kept on the server and the emailed link
 *                       brings it back, on this device or another.
 */

export type SendLinkAnswer =
  /** Signed in on this device: carry on and send. */
  | { status: "signed-in" }
  /** A link was emailed; the plan is waiting behind it. */
  | { status: "check-email" }
  | { status: "error"; reason: SendLinkError }

export type SendLinkError = "email" | "busy" | "mail" | "other"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** The address as it is stored and compared: trimmed, lowercase. Null when it is not one. */
export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const value = raw.trim().toLowerCase()
  return value.length <= 254 && EMAIL.test(value) ? value : null
}

/** What the screen says when sending the link did not work. */
export function sendLinkErrorText(reason: SendLinkError): string {
  switch (reason) {
    case "email":
      return "that doesn’t look like an email address. check it and try again."
    case "busy":
      return "too many tries from here. wait a few minutes, then try again."
    case "mail":
      return "we couldn’t send the email. check the address, then try again."
    default:
      return "that didn’t work. check your connection, then try again."
  }
}

/**
 * Where the emailed link lands after signing in: the editor, about to send.
 * `then: "open"` is "just save it" (story 94): the plan is made and its page
 * opens, with no share sheet.
 */
export function arrivalPath(kind: string, claim?: string | null, then?: "open" | null): string {
  const type = kind === "trip" ? "trip" : "event"
  return `/start/plan?type=${type}&send=1${claim ? `&claim=${encodeURIComponent(claim)}` : ""}${then === "open" ? "&then=open" : ""}`
}

/** A path on this site and nothing else, for the `next` of an emailed link. */
export function safeNext(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback
  return raw
}

/** The largest plan the server will hold for someone: a cover photo fits, a film does not. */
export const MAX_PENDING_BYTES = 3_000_000

/** Version of the terms a one-field account agrees to by continuing. */
export const TERMS_VERSION = "1.0.0"
