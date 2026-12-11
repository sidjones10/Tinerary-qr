/**
 * Story 45: the account and security emails.
 *
 * Each function returns the subject, the inner html (wrapped by the shared
 * email shell in lib/email-notifications.ts, so story 41's base layout
 * restyles them with everything else) and a plain-text part.
 *
 * Copy is lowercase, with no exclamation marks. Anything a person typed (a trip
 * title) is shown exactly as typed, and escaped.
 */

import { escapeHtml } from "@/lib/sanitize"
import { timeZoneName } from "@/lib/device-defaults"
import { isValidTimeZone } from "@/lib/timezone"
import { deletionDateText, KEEP_BUTTON } from "@/lib/account-deletion"

export type RenderedEmail = { subject: string; preheader: string; body: string; text: string }

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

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
  return first ? `hi ${first},` : "hi,"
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

const button = (href: string, label: string) =>
  `<p style="text-align:center;margin:28px 0;"><a href="${escapeHtml(href)}" class="cta-btn" style="background:#1A1A1A;">${escapeHtml(label)}</a></p>`

const heading = (text: string) => `<div class="masthead" style="background:#1A1A1A;"><h1>${escapeHtml(text)}</h1></div>`

// ─── password reset ───────────────────────────────────────────────────

export function passwordResetEmail(resetUrl: string): RenderedEmail {
  return {
    subject: "reset your password",
    preheader: "this link expires in 1 hour.",
    body: `
      ${heading("reset your password")}
      <div class="body-content">
        <p>someone asked to reset the password on your tinerary account. press the button to pick a new one.</p>
        ${button(resetUrl, "pick a new password")}
        <div class="info-card info-card-alert">
          <strong>this link expires in 1 hour.</strong><br>
          if you didn&rsquo;t ask for this, ignore it. your password stays the same.
        </div>
      </div>`,
    text: [
      "reset your password",
      "",
      "someone asked to reset the password on your tinerary account. open this link to pick a new one:",
      resetUrl,
      "",
      "this link expires in 1 hour.",
      "if you didn't ask for this, ignore it. your password stays the same.",
    ].join("\n"),
  }
}

// ─── new sign-in ──────────────────────────────────────────────────────

export function signInAlertEmail(params: {
  name?: string | null
  device: string
  ipAddress?: string | null
  when: Date | string
  timeZone: string | null | undefined
  /** The "that wasn't me" page. Null when no sign-in record could be saved. */
  notMeUrl: string | null
}): RenderedEmail {
  const when = signInTimeText(params.when, params.timeZone)
  const device = params.device.toLowerCase()
  const ip = params.ipAddress && params.ipAddress !== "Unknown" ? params.ipAddress : null
  const resetUrl = `${APP_URL}/auth/forgot-password`
  const notMe = "that wasn't me, sign out everywhere"

  const action = params.notMeUrl
    ? `
        <p>if this wasn&rsquo;t you, press the button. it signs your account out on every device and sends you an email to pick a new password.</p>
        ${button(params.notMeUrl, notMe)}`
    : `
        <p>if this wasn&rsquo;t you, <a href="${escapeHtml(resetUrl)}">reset your password</a> now. that signs your account out everywhere.</p>`

  return {
    subject: "new sign-in to your tinerary account",
    preheader: `${device}, ${when}`,
    body: `
      ${heading("new sign-in")}
      <div class="body-content">
        <p>${escapeHtml(hi(params.name))}</p>
        <p>your tinerary account was just signed in to.</p>
        <div class="info-card">
          <div class="detail-row"><span class="detail-label">when:</span> ${escapeHtml(when)}</div>
          <div class="detail-row"><span class="detail-label">device:</span> ${escapeHtml(device)}</div>
          ${ip ? `<div class="detail-row"><span class="detail-label">ip address:</span> ${escapeHtml(ip)}</div>` : ""}
        </div>
        <p>if this was you, there&rsquo;s nothing to do.</p>
        ${action}
      </div>`,
    text: [
      hi(params.name),
      "",
      "your tinerary account was just signed in to.",
      `when: ${when}`,
      `device: ${device}`,
      ...(ip ? [`ip address: ${ip}`] : []),
      "",
      "if this was you, there's nothing to do.",
      params.notMeUrl
        ? `if it wasn't, ${notMe}: ${params.notMeUrl}`
        : `if it wasn't, reset your password now: ${resetUrl}`,
    ].join("\n"),
  }
}

// ─── account deletion warning ─────────────────────────────────────────

export function deletionWarningEmail(params: {
  name?: string | null
  deletionDate: string
  daysRemaining: number
  timeZone?: string | null
}): RenderedEmail {
  const zone = isValidTimeZone(params.timeZone) ? params.timeZone : undefined
  const date = deletionDateText(params.deletionDate, zone)
  const days = params.daysRemaining === 1 ? "1 day" : `${params.daysRemaining} days`
  const keepUrl = `${APP_URL}/settings?section=account`
  return {
    subject: `your tinerary account will be deleted in ${days}`,
    preheader: `press "${KEEP_BUTTON}" before ${date} to stop it.`,
    body: `
      ${heading("your account will be deleted")}
      <div class="body-content">
        <p>${escapeHtml(hi(params.name))}</p>
        <p>you asked to delete your tinerary account. it will be deleted on <strong>${escapeHtml(date)}</strong>, ${days} from now.</p>
        <p>that removes your trips and events, your photos, comments and answers, and who you follow. it can&rsquo;t be undone after that day.</p>
        <p>changed your mind? sign in and press &quot;${KEEP_BUTTON}&quot;. signing in alone won&rsquo;t stop it.</p>
        ${button(keepUrl, KEEP_BUTTON)}
        <p style="color:#6B6B6B;font-size:14px;">if you meant to delete it, there&rsquo;s nothing to do.</p>
      </div>`,
    text: [
      hi(params.name),
      "",
      `you asked to delete your tinerary account. it will be deleted on ${date}, ${days} from now.`,
      "that removes your trips and events, your photos, comments and answers, and who you follow. it can't be undone after that day.",
      "",
      `changed your mind? sign in and press "${KEEP_BUTTON}". signing in alone won't stop it.`,
      keepUrl,
      "",
      "if you meant to delete it, there's nothing to do.",
    ].join("\n"),
  }
}

// ─── [owner] cancelled [title] ────────────────────────────────────────

export function cancelledEmail(params: { owner: string | null | undefined; title: string; kind: string | null | undefined }): RenderedEmail {
  const who = emailFirstName(params.owner) ?? "someone"
  const title = params.title.trim() || "untitled"
  const kind = params.kind === "event" ? "event" : "trip"
  const line = `${who} cancelled ${title}`
  return {
    subject: line,
    preheader: `this ${kind} is off.`,
    body: `
      <div class="masthead" style="background:#1A1A1A;"><h1>${escapeHtml(who)} cancelled ${escapeHtml(title)}</h1></div>
      <div class="body-content">
        <p>this ${kind} is off. its link no longer works.</p>
      </div>`,
    text: [line, "", `this ${kind} is off. its link no longer works.`].join("\n"),
  }
}
