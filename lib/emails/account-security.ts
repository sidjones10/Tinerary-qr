/**
 * Story 45: the account and security emails.
 *
 * Each function returns the subject, preheader, html and plain text, built on
 * story 41's one layout (lib/email/layout.ts). Subjects and preheaders live
 * with every other email's in lib/email/subjects.ts.
 *
 * Copy is lowercase, with no exclamation marks. Anything a person typed (a trip
 * title) is shown exactly as typed, and escaped.
 */

import { escapeHtml } from "@/lib/sanitize"
import { timeZoneName } from "@/lib/device-defaults"
import { isValidTimeZone } from "@/lib/timezone"
import { deletionDateText, KEEP_BUTTON } from "@/lib/account-deletion"
import { emailCard, emailLayout } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { EMAIL_ORIGIN } from "@/lib/email/links"

export type BuiltEmail = { subject: string; preheader: string; html: string; text: string }

/** How long the "that wasn't me" link in a sign-in email keeps working. */
export const REVOKE_LINK_DAYS = 30

export function revokeLinkUsable(signedInAt: string | Date, now: Date = new Date()): boolean {
  const at = new Date(signedInAt).getTime()
  if (Number.isNaN(at)) return false
  return now.getTime() - at <= REVOKE_LINK_DAYS * 86_400_000
}

/**
 * A first name to greet someone by, lowercased, or null. Never anything built
 * from an email address (story 70).
 */
export function emailFirstName(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? ""
  if (!first || first.includes("@")) return null
  return first.toLowerCase()
}

const hi = (name: string | null | undefined) => {
  const first = emailFirstName(name)
  return first ? `<p>hi ${escapeHtml(first)},</p>` : ""
}

/** "friday, december 11, 2026 at 3:05 pm central time", in the given zone, or utc said out loud. */
export function signInTimeText(when: Date | string, timeZone: string | null | undefined): string {
  const at = typeof when === "string" ? new Date(when) : when
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC"
  const day = at.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: zone })
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone })
  const zoneText = zone === "UTC" ? "utc" : timeZoneName(zone)
  return `${day} at ${time} ${zoneText}`.toLowerCase().replace(/ /g, " ")
}

// ─── password reset ───────────────────────────────────────────────────

export function passwordResetEmail(resetUrl: string): BuiltEmail {
  const { subject, preheader } = emailCopy("password_reset")
  const { html, text } = emailLayout({
    preheader,
    heading: "reset your password",
    body: `
      <p>someone asked to reset the password on your tinerary account. press the button to pick a new one.</p>
      ${emailCard("<strong>this link expires in 1 hour.</strong><br>if you didn't ask for this, ignore it. your password stays the same.")}`,
    button: { label: "pick a new password", url: resetUrl },
  })
  return { subject, preheader, html, text }
}

// ─── new sign-in ──────────────────────────────────────────────────────

export const NOT_ME = "that wasn't me, sign out everywhere"

export function signInAlertEmail(params: {
  name?: string | null
  device: string
  ipAddress?: string | null
  when: Date | string
  timeZone: string | null | undefined
  /** The "that wasn't me" page. Null when no sign-in record could be saved. */
  notMeUrl: string | null
}): BuiltEmail {
  const copy = emailCopy("signin_alert")
  const subject = copy.subject
  const preheader = params.notMeUrl ? copy.preheader : "if that wasn't you, reset your password."
  const when = signInTimeText(params.when, params.timeZone)
  const device = params.device.toLowerCase()
  const ip = params.ipAddress && params.ipAddress !== "Unknown" ? params.ipAddress : null
  const resetUrl = `${EMAIL_ORIGIN}/auth/forgot-password`

  const details = [
    `<strong>when:</strong> ${escapeHtml(when)}`,
    `<strong>device:</strong> ${escapeHtml(device)}`,
    ...(ip ? [`<strong>ip address:</strong> ${escapeHtml(ip)}`] : []),
  ].join("<br>")

  const action = params.notMeUrl
    ? "<p>if this wasn't you, press the button. it signs your account out on every device and sends you an email to pick a new password.</p>"
    : `<p>if this wasn't you, <a href="${escapeHtml(resetUrl)}">reset your password</a> now. that signs your account out everywhere.</p>`

  const { html, text } = emailLayout({
    preheader,
    heading: "new sign-in",
    body: `
      ${hi(params.name)}
      <p>your tinerary account was just signed in to.</p>
      ${emailCard(details)}
      <p>if this was you, there's nothing to do.</p>
      ${action}`,
    button: params.notMeUrl ? { label: NOT_ME, url: params.notMeUrl } : undefined,
  })
  return { subject, preheader, html, text }
}

// ─── account deletion warning ─────────────────────────────────────────

export function deletionWarningEmail(params: {
  name?: string | null
  deletionDate: string
  daysRemaining: number
  timeZone?: string | null
}): BuiltEmail {
  const { subject, preheader } = emailCopy("account_deletion_warning", { days: params.daysRemaining })
  const zone = isValidTimeZone(params.timeZone) ? params.timeZone : undefined
  const date = deletionDateText(params.deletionDate, zone)
  const days = params.daysRemaining === 1 ? "1 day" : `${params.daysRemaining} days`
  const { html, text } = emailLayout({
    preheader,
    heading: "your account will be deleted",
    body: `
      ${hi(params.name)}
      <p>you asked to delete your tinerary account. it will be deleted on <strong>${escapeHtml(date)}</strong>, ${days} from now.</p>
      <p>that removes your trips and events, your photos, comments and answers, and who you follow. it can't be undone after that day.</p>
      <p>changed your mind? sign in and press &quot;${KEEP_BUTTON}&quot;. signing in alone won't stop it.</p>`,
    button: { label: KEEP_BUTTON, url: `${EMAIL_ORIGIN}/settings?section=account` },
    footerNote: "if you meant to delete it, there's nothing to do.",
  })
  return { subject, preheader, html, text }
}

// ─── [owner] cancelled [title] ────────────────────────────────────────

export function cancelledEmail(params: { owner: string | null | undefined; title: string; kind: string | null | undefined }): BuiltEmail {
  const who = emailFirstName(params.owner) ?? "someone"
  const title = params.title.trim() || "untitled"
  const kind = params.kind === "event" ? "event" : "trip"
  const { subject, preheader } = emailCopy("trip_cancelled", { name: who, title, kind })
  // No button: the plan's page is gone.
  const { html, text } = emailLayout({
    preheader,
    heading: `${who} cancelled ${title}`,
    body: `<p>this ${kind} is off. its link no longer works.</p>`,
  })
  return { subject, preheader, html, text }
}
