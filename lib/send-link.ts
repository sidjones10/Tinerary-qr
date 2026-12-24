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

import { MIN_AGE } from "@/lib/age"
import { LEGAL_VERSION } from "@/lib/legal/meta"

export type SendLinkAnswer =
  /** Signed in on this device: carry on and send. */
  | { status: "signed-in" }
  /** A link was emailed; the plan is waiting behind it. `title` names it on the screen. */
  | { status: "check-email"; title?: string }
  | { status: "error"; reason: SendLinkError }

/**
 * offline: the device has no connection (the only time the screen says so).
 * server:  something on our side broke (story 102). "other" reads the same.
 * network: the visitor is on Tor. dots: a gmail address full of dots (lib/server/email-guard.ts).
 */
export type SendLinkError = "email" | "network" | "dots" | "busy" | "mail" | "offline" | "server" | "other" | "birth" | "age"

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
    case "birth":
      return "that doesn’t look like a date. type it as month, day, year, like 07/04/2001."
    case "age":
      return `tinerary is ${MIN_AGE} and over, so we can’t make you an account. nothing you typed was kept.`
    case "network":
      return "we can’t send email from this network. turn off tor or your vpn, then try again."
    case "dots":
      return "that address has a lot of dots in it. gmail ignores them, so try it without."
    case "busy":
      return "too many tries from here. wait a few minutes, then try again."
    case "mail":
      return "we couldn’t send the email. check the address, then try again."
    case "offline":
      return OFFLINE_TEXT
    default:
      return SERVER_FAULT_TEXT
  }
}

/** Story 102: what a server fault says. Never "check your connection". */
export const SERVER_FAULT_TEXT = "that’s on us, not you. your plan is saved on this device. try again in a minute."

/**
 * Story 102: which error a failed request was. Offline only when the device
 * says it is; a request that threw while online, or any 5xx without a
 * reason of its own, is ours.
 */
export function failureFrom(seen: { online: boolean; thrown?: boolean; status?: number; reason?: SendLinkError | null }): SendLinkError {
  if (!seen.online) return "offline"
  if (seen.thrown) return "server"
  const known: SendLinkError[] = ["email", "network", "dots", "busy", "mail", "birth", "age"]
  if (seen.reason && known.includes(seen.reason)) return seen.reason
  return "server"
}

/** The words under "check your email", the same for every address (story 102). */
export function checkEmailText(title: string, action: "save" | "steal" = "save"): string {
  const name = title.trim()
  return `tap the link to ${action} ${name || (action === "steal" ? "the plan" : "your plan")}.`
}

/**
 * Posts one of the email steps and says what happened, in story 102's terms.
 * `fetch` throwing while the device is offline is "offline"; everything else
 * that is not a clear answer is "server".
 */
export async function postEmailStep<T extends SendLinkAnswer>(url: string, body: unknown): Promise<T | { status: "error"; reason: SendLinkError }> {
  const online = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false)
  if (!online()) return { status: "error", reason: "offline" }
  let res: Response
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  } catch {
    return { status: "error", reason: failureFrom({ online: online(), thrown: true }) }
  }
  const answer = (await res.json().catch(() => null)) as T | null
  if (res.ok && answer && answer.status !== "error") return answer
  const reason = answer && answer.status === "error" ? answer.reason : null
  return { status: "error", reason: failureFrom({ online: online(), status: res.status, reason }) }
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

/** Version of the terms a one-field account agrees to by continuing (story 104: one number for every sign-up). */
export const TERMS_VERSION = LEGAL_VERSION

/** Story 102: is the device offline right now? Only then do we say "check your connection". */
export function deviceOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false
}

export const OFFLINE_TEXT = "you’re offline. check your connection, then try again."

/** What a failed save says: offline when the device is, otherwise it is on us. */
export function honestFailureText(offline = deviceOffline()): string {
  return offline ? OFFLINE_TEXT : SERVER_FAULT_TEXT
}
