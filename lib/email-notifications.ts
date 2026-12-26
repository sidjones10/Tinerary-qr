import { buildCohostEmail } from "@/lib/cohost-email"
import type { TripRef } from "@/lib/trip-link"
import { AsyncLocalStorage } from "node:async_hooks"
import { Resend } from "resend"
import { createClient as createServiceClient } from "@supabase/supabase-js"
import { escapeHtml } from "@/lib/sanitize"
import { BILLING_EMAILS_ENABLED } from "@/lib/billing-emails"
import { BRAND_INK, BRAND_MUTED, BRAND_TINT } from "@/lib/brand"
import { emailCard, emailLayout, htmlToText, EMAIL_FONT_STACK, EMAIL_HEADING_STACK } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { EMAIL_ORIGIN, START_URL, planLink } from "@/lib/email/links"
import { EmailSuppressedError, SUPPRESSED_ERROR, isSuppressionExempt, suppressedAmong } from "@/lib/email-suppression"
import { cancelledEmail, deletionWarningEmail, passwordResetEmail, signInAlertEmail } from "@/lib/emails/account-security"
import { buildInviteEmail, type InviteTrip } from "@/lib/invite-email"
import { confirmEmailCopy } from "@/lib/emails/confirm-save"

// ─── Preview capture (story 48) ───────────────────────────────────────
// The admin email preview renders each template by calling the real send
// function inside captureEmails(). While a capture is running, nothing goes
// to Resend and nothing is written to email_logs: the message is handed back
// instead. So the preview always shows exactly what the app sends.
// Keep every send going through sendEmail()/getResendClient() and logEmail().

export interface CapturedEmail {
  to: unknown
  subject: string
  html: string
  text?: string
}

const captureSink = new AsyncLocalStorage<CapturedEmail[]>()

export async function captureEmails(run: () => Promise<unknown>): Promise<CapturedEmail[]> {
  const sink: CapturedEmail[] = []
  await captureSink.run(sink, run)
  return sink
}

const capturingClient = {
  emails: {
    send: async (msg: { to: unknown; subject: string; html?: string; text?: string }) => {
      captureSink.getStore()?.push({ to: msg.to, subject: msg.subject, html: msg.html ?? "", text: msg.text })
      return { data: { id: "preview" }, error: null }
    },
  },
} as unknown as Resend

// Lazy-load Resend client to avoid build-time API key requirement
let resendClient: Resend | null = null

export function getResendClient(): Resend {
  if (captureSink.getStore()) return capturingClient
  if (!resendClient) {
    if (!process.env.RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY is not set")
    }
    const client = new Resend(process.env.RESEND_API_KEY)

    // The SDK resolves with { data: null, error } instead of throwing when the
    // API rejects a send (e.g. an unverified from-domain). Throw so each
    // sender's catch block logs the email as failed rather than sent.
    const send = client.emails.send.bind(client.emails)
    client.emails.send = (async (...args: Parameters<typeof send>) => {
      // Story 41: every email carries a plain-text part, not HTML only.
      const payload = args[0] as unknown as { html?: unknown; text?: unknown }
      if (payload && typeof payload.html === "string" && !payload.text) {
        payload.text = htmlToText(payload.html)
      }
      const result = await send(...args)
      if (result.error) {
        throw new Error(result.error.message)
      }
      return result
    }) as typeof send

    resendClient = client
  }
  return resendClient
}

type SendPayload = Parameters<Resend["emails"]["send"]>[0]

/**
 * Story 50: every email goes through here. An address on the suppression
 * list (it bounced for good, bounced repeatedly, or marked us as spam) gets
 * nothing except password resets, sign-in links and security alerts. When
 * the list can't be read, only those exempt emails go.
 */
export async function sendEmail(emailType: string, payload: SendPayload) {
  // A preview capture sends nothing, so it has no suppression list to check.
  if (!captureSink.getStore() && !isSuppressionExempt(emailType)) {
    const recipients = [payload.to, payload.cc, payload.bcc].flat().filter(Boolean) as string[]
    const blocked = await suppressedAmong(serviceClient(), recipients)
    if (blocked.size > 0) throw new EmailSuppressedError()
  }
  return getResendClient().emails.send(payload)
}

let serviceDb: ReturnType<typeof createServiceClient> | null = null
function serviceClient() {
  if (!serviceDb) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) throw new Error("couldn't check the suppression list: supabase env vars not set")
    serviceDb = createServiceClient(url, key)
  }
  return serviceDb
}

// The from-domain must be verified in Resend, or every send is rejected.
export const FROM_EMAIL = "Tinerary <noreply@tinerary.com>"
// www is the canonical host; the bare domain redirects to it.
export const APP_URL = EMAIL_ORIGIN

// ─── Email logging ─────────────────────────────────────────────────
// Logs every outbound email to the email_logs table for the admin
// communications dashboard. Uses dynamic import to avoid circular deps.

export async function logEmail(params: {
  recipientEmail: string
  emailType: string
  subject: string
  status: "sent" | "failed" | "suppressed"
  resendId?: string
  errorMessage?: string
  userId?: string
  metadata?: Record<string, unknown>
}) {
  if (captureSink.getStore()) return
  try {
    const { createClient } = await import("@supabase/supabase-js")
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) return

    const admin = createClient(supabaseUrl, serviceKey)
    await admin.from("email_logs").insert({
      recipient_email: params.recipientEmail,
      email_type: params.emailType,
      subject: params.subject,
      // A send held back by the suppression list is not a failure.
      status: params.status === "failed" && params.errorMessage === SUPPRESSED_ERROR ? "suppressed" : params.status,
      resend_id: params.resendId || null,
      error_message: params.errorMessage || null,
      user_id: params.userId || null,
      metadata: params.metadata || {},
    })
  } catch (err) {
    // Never let logging failures break email delivery
    console.error("Failed to log email:", err)
  }
}

// ─── Email layout (story 41) ─────────────────────────────────────────
// Every email is built with emailLayout() from lib/email/layout.ts. The
// subjects and preheaders live in lib/email/subjects.ts, links come from
// lib/email/links.ts (tinerary.com, /p/ for plans, /start to start one).

/**
 * @deprecated Build new emails with emailLayout() from lib/email/layout.
 * Kept while stories 42-50 move each template onto it: puts an old-style
 * body inside the new layout, mapping the retired palette and fonts to the
 * site's tokens and lifting small type to 16px.
 */
export function postcardEmail(body: string, footerNote?: string, preheader = ""): string {
  return emailLayout({ preheader, body: legacyBody(body), footerNote }).html
}

// Old bands (orange, brown, black) become the pale tint with ink text, so
// the layout's gradient header stays the only band.
const LEGACY_BACKGROUNDS = new Set(["#d4792c", "#1a1a1a", "#2c2420", "#2b2b2b", "#f8f3ef", "#fef0ec", "#fcfaf8"])
const LEGACY_TEXT: Record<string, string> = {
  "#d4792c": "#db1f6b", // old orange -> --brand-pink-text
  "#fcfaf8": BRAND_INK,
  "#1a1a1a": BRAND_INK,
  "#2b2b2b": BRAND_INK,
  "#2c2420": BRAND_INK,
  "#9b8e7e": BRAND_MUTED,
  "#b8a99a": BRAND_MUTED,
}
const LEGACY_LINE = "#e8dde3"

function legacyBody(body: string): string {
  return body
    .replace(/'Nohemi'[^;"]*/g, EMAIL_HEADING_STACK)
    .replace(/'Nunito Sans'[^;"]*/g, EMAIL_FONT_STACK)
    .replace(/background(-image)?:\s*linear-gradient\([^)]*\)/gi, `background-color:${BRAND_TINT}`)
    .replace(/background(-color)?:\s*(#[0-9a-f]{6})\b/gi, (m, _c, hex: string) =>
      LEGACY_BACKGROUNDS.has(hex.toLowerCase()) ? `background-color:${BRAND_TINT}` : m,
    )
    .replace(/(^|[;"\s])color:\s*(#[0-9a-f]{6}|rgba\(252,\s*250,\s*248,[^)]*\))/gi, (m, lead: string, value: string) => {
      const mapped = value.startsWith("rgba") ? BRAND_INK : LEGACY_TEXT[value.toLowerCase()]
      return mapped ? `${lead}color:${mapped}` : m
    })
    .replace(/border(-top|-left|-bottom)?:\s*([0-9]+px solid )(#[0-9a-f]{6})\b/gi, (_m, side = "", width: string) => `border${side}:${width}${LEGACY_LINE}`)
    .replace(/font-size:\s*(?:1[0-5]|[0-9])px/g, "font-size:16px")
}

// ─── Welcome email (story 49) ─────────────────────────────────────────
// Says only what the product does today: start something, add people,
// steal a trip. One button, to /start. No images.

export const WELCOME_SUBJECT = emailCopy("welcome").subject

const WELCOME_STEPS: { title: string; line: string }[] = [
  {
    title: "start something",
    line: "a trip if you're going somewhere, an event if you're staying in town. add a few stops.",
  },
  {
    title: "add people",
    line: "drop it in the group chat. friends answer i'm in, maybe or can't with just a first name, no sign-up.",
  },
  {
    title: "steal a trip",
    line: "see a plan you like on discover? steal it and make it yours.",
  },
]

// First name only, exactly as typed. Placeholder names get no greeting.
function welcomeFirstName(name?: string | null): string | null {
  const first = (name || "").trim().split(/\s+/)[0] || ""
  if (!first || ["traveler", "there", "someone"].includes(first.toLowerCase())) return null
  return first
}

export function welcomeEmailContent(name?: string | null): { subject: string; html: string; text: string } {
  const first = welcomeFirstName(name)
  const { subject, preheader } = emailCopy("welcome")

  const steps = WELCOME_STEPS.map(
    (step) => `<li><strong>${step.title}</strong><br>${escapeHtml(step.line)}</li>`,
  ).join("")

  const { html, text } = emailLayout({
    preheader,
    heading: "you're in",
    body: `${first ? `<p>hi ${escapeHtml(first)},</p>` : ""}<p>here's what to do first:</p><ol>${steps}</ol>`,
    button: { label: "start something", url: START_URL },
  })

  return { subject, html, text }
}

/**
 * Send welcome email to new users
 */
export async function sendWelcomeEmail(email: string, name?: string | null) {
  const { subject, html, text } = welcomeEmailContent(name)
  try {
    const { data: resendData } = await sendEmail("welcome", { from: FROM_EMAIL, to: email, subject, html, text })
    await logEmail({ recipientEmail: email, emailType: "welcome", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending welcome email:", error)
    await logEmail({ recipientEmail: email, emailType: "welcome", subject, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * The invite email (story 42). One template for everyone the owner adds by
 * email, with or without an account: no sign-up, and no link that carries
 * their address or goes through /auth. See lib/invite-email.ts.
 */
export async function sendInviteEmail(params: {
  recipientEmail: string
  inviterName?: string | null
  trip: InviteTrip
  stops?: string[]
  userId?: string
}) {
  const { recipientEmail, trip } = params
  const email = buildInviteEmail({
    inviterName: params.inviterName,
    trip,
    stops: params.stops,
    origin: APP_URL,
  })
  try {
    const { data: resendData } = await sendEmail("event_invite", {
      from: FROM_EMAIL,
      to: recipientEmail,
      subject: email.subject,
      html: email.html,
      text: email.text,
    })
    await logEmail({
      recipientEmail,
      emailType: "event_invite",
      subject: email.subject,
      status: "sent",
      resendId: resendData?.id,
      userId: params.userId,
      metadata: { itineraryId: trip.id },
    })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending invite email:", error)
    await logEmail({
      recipientEmail,
      emailType: "event_invite",
      subject: email.subject,
      status: "failed",
      errorMessage: error.message,
      userId: params.userId,
      metadata: { itineraryId: trip.id },
    })
    return { success: false, error: error.message }
  }
}

/** Story 118: "[owner] made you a co-host. sign in to edit.", with the plan's share link. */
export async function sendCohostEmail(params: { recipientEmail: string; ownerName?: string | null; trip: TripRef & { title: string } }) {
  const email = buildCohostEmail({ ownerName: params.ownerName, trip: params.trip, origin: APP_URL })
  const log = { recipientEmail: params.recipientEmail, emailType: "cohost_added", subject: email.subject, metadata: { itineraryId: params.trip.id } }
  try {
    const { data } = await sendEmail("cohost_added", { from: FROM_EMAIL, to: params.recipientEmail, subject: email.subject, html: email.html, text: email.text })
    await logEmail({ ...log, status: "sent", resendId: data?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending co-host email:", error)
    await logEmail({ ...log, status: "failed", errorMessage: error.message })
    return { success: false }
  }
}

/**
 * Send password reset email
 */
export async function sendPasswordResetEmail(email: string, resetUrl: string) {
  const mail = passwordResetEmail(resetUrl)
  try {
    const { data: resendData } = await sendEmail("password_reset", {
      from: FROM_EMAIL,
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    })
    await logEmail({ recipientEmail: email, emailType: "password_reset", subject: mail.subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending password reset email:", error)
    await logEmail({ recipientEmail: email, emailType: "password_reset", subject: mail.subject, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * The link that signs someone in without a password. Sent from "send the
 * link": to a new account as its way back in, and to an address that already
 * has an account as the way to finish sending the plan it just made.
 * Copy is lowercase, like the rest of the interface.
 */
/** Why the sign-in link was asked for; it sets the email's heading and button. */
export type SignInLinkReason = "first-plan" | "finish-plan" | "finish-save-plan" | "sign-in" | "finish-save" | "finish-steal" | "confirm-save" | "confirm-steal"

/**
 * `confirm-save` / `confirm-steal` (story 102): an address that already has an
 * account, from someone signed out. Nothing is attached until the button is
 * tapped. `title` names the plan. `shared`: the link signs in for that
 * browser session only ("this is a shared device").
 */
export async function sendSignInLinkEmail(params: { email: string; tokenHash: string; next: string; reason: SignInLinkReason; title?: string; shared?: boolean }) {
  const confirm = params.reason === "confirm-save" || params.reason === "confirm-steal" ? confirmEmailCopy(params.title || "", params.reason === "confirm-steal" ? "steal" : "save") : null
  const copy = confirm ?? {
    "first-plan": {
      heading: "your plan is saved",
      body: "your link is ready to share. this button signs you back in to tinerary, on this device or any other. no password needed.",
      button: "sign in to tinerary",
    },
    "finish-plan": {
      heading: "your plan is waiting",
      body: "open this on any device to sign in. the plan you just made will be there, ready to send.",
      button: "sign in and send my plan",
    },
    // Story 94: "just save it", and save / steal on someone else's plan.
    "finish-save-plan": {
      heading: "your plan is waiting",
      body: "open this on any device to sign in. the plan you just made will be saved and opened for you.",
      button: "sign in and save my plan",
    },
    "finish-save": {
      heading: "sign in to save it",
      body: "this button signs you in and saves the plan to your list, on this device or any other. no password needed.",
      button: "sign in and save it",
    },
    "finish-steal": {
      heading: "sign in to steal it",
      body: "this button signs you in and makes you your own copy of the plan to change. no password needed.",
      button: "sign in and steal it",
    },
    "sign-in": {
      heading: "sign in to tinerary",
      body: "this button signs you in, on this device or any other. no password needed.",
      button: "sign in to tinerary",
    },
  }[params.reason as Exclude<SignInLinkReason, "confirm-save" | "confirm-steal">]
  const standard = emailCopy(
    params.reason === "first-plan" ? "sign_in_link_first_plan" : params.reason === "finish-plan" ? "sign_in_link_finish_plan" : "sign_in_link",
  )
  const subject = confirm ? confirm.subject.replace(/[\r\n]+/g, " ").slice(0, 200) : standard.subject
  const preheader = confirm ? "one tap and it’s yours. nothing changes until you tap." : standard.preheader
  try {
    const url = `${APP_URL}/auth/confirm?token_hash=${encodeURIComponent(params.tokenHash)}&next=${encodeURIComponent(params.next)}${params.shared ? "&shared=1" : ""}`
    const { html, text } = emailLayout({
      preheader,
      heading: copy.heading,
      body: `<p>${copy.body}</p>`,
      button: { label: copy.button, url },
      footerNote: "this link works once and expires in 1 hour. if you didn&rsquo;t ask for it, ignore this email. nothing changes.",
    })
    const { data: resendData } = await sendEmail("sign_in_link", {
      from: FROM_EMAIL,
      to: params.email,
      subject,
      html,
      text,
    })
    await logEmail({ recipientEmail: params.email, emailType: "sign_in_link", subject, status: "sent", resendId: resendData?.id })
    return { success: true as const }
  } catch (error: any) {
    console.error("Error sending sign-in link email:", error)
    await logEmail({ recipientEmail: params.email, emailType: "sign_in_link", subject, status: "failed", errorMessage: error.message })
    return { success: false as const, error: error.message as string }
  }
}

/**
 * The one reminder a trip or event sends: the day before, at 9am on the
 * recipient's clock (story 43). Title, date, place and the first day's stops,
 * with "open the plan" and "print cards". The send and the admin preview both
 * render through this, so a preview is exactly what recipients get.
 */
export interface DayBeforeEmail {
  name?: string | null
  title: string
  kind: "trip" | "event"
  /** Already written out, "saturday, december 12". */
  date: string
  place?: string | null
  stops: { title: string; time?: string | null; location?: string | null }[]
  planUrl: string
  printUrl: string
}

export function renderDayBeforeEmail(params: DayBeforeEmail): { subject: string; html: string; text: string } {
  const { title, kind, date, place, stops, planUrl, printUrl } = params
  const firstName = (params.name ?? "").trim().split(/\s+/)[0] || ""
  const { subject, preheader } = emailCopy("countdown_reminder", { title, when: "tomorrow" })
  const dayLabel = kind === "trip" ? "day 1" : "the plan"

  const stopItems = stops.length
    ? `<ul>${stops
        .map((s) => `<li>${s.time ? `${escapeHtml(s.time)} &middot; ` : ""}<strong>${escapeHtml(s.title)}</strong>${s.location ? `, ${escapeHtml(s.location)}` : ""}</li>`)
        .join("")}</ul>`
    : "<p>no stops yet</p>"

  const body = `
    ${firstName ? `<p>hi ${escapeHtml(firstName)},</p>` : ""}
    ${emailCard(`<strong>when:</strong> ${escapeHtml(date)}${place ? `<br><strong>where:</strong> ${escapeHtml(place)}` : ""}`)}
    <p><strong>${dayLabel}</strong></p>
    ${stopItems}
    <p>going to print? <a href="${escapeHtml(printUrl)}">print cards</a></p>`

  const { html, text } = emailLayout({
    preheader,
    heading: `${escapeHtml(title)} is tomorrow`,
    body,
    button: { label: "open the plan", url: planUrl },
  })
  return { subject, html, text }
}

export async function sendCountdownReminderEmail(params: DayBeforeEmail & { email: string; itineraryId: string }) {
  const { email, itineraryId } = params
  const { subject, html, text } = renderDayBeforeEmail(params)
  try {
    const { data: resendData } = await sendEmail("countdown_reminder", { from: FROM_EMAIL, to: email, subject, html, text })
    await logEmail({ recipientEmail: email, emailType: "countdown_reminder", subject, status: "sent", resendId: resendData?.id, metadata: { itineraryId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending day-before reminder email:", error)
    await logEmail({ recipientEmail: email, emailType: "countdown_reminder", subject, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * New sign-in alert (story 45). The time is shown in the person's own zone
 * (see lib/server/email-time-zone.ts). The button opens /auth/not-me, which
 * asks before signing out everywhere, so a mail scanner that opens links
 * can't lock anyone out.
 */
export async function sendSignInAlertEmail(params: {
  email: string
  name?: string
  ipAddress?: string
  userAgent?: string
  deviceInfo?: string
  revokeToken: string | null
  signInTime: string
  timeZone?: string | null
}) {
  const { email, name, ipAddress, userAgent, deviceInfo, revokeToken, signInTime, timeZone } = params
  let deviceDisplay = deviceInfo || "unknown device"
  if (!deviceInfo && userAgent) {
    if (userAgent.includes("iPhone")) deviceDisplay = "iPhone"
    else if (userAgent.includes("iPad")) deviceDisplay = "iPad"
    else if (userAgent.includes("Android")) deviceDisplay = "android phone"
    else if (userAgent.includes("Mac")) deviceDisplay = "mac"
    else if (userAgent.includes("Windows")) deviceDisplay = "windows pc"
    else if (userAgent.includes("Linux")) deviceDisplay = "linux computer"
    else deviceDisplay = "web browser"
  }
  const mail = signInAlertEmail({
    name,
    device: deviceDisplay,
    ipAddress,
    when: signInTime,
    timeZone,
    notMeUrl: revokeToken ? `${APP_URL}/auth/not-me?token=${encodeURIComponent(revokeToken)}` : null,
  })
  try {
    const { data: resendData } = await sendEmail("signin_alert", {
      from: FROM_EMAIL,
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    })
    await logEmail({ recipientEmail: email, emailType: "signin_alert", subject: mail.subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending sign-in alert email:", error)
    await logEmail({ recipientEmail: email, emailType: "signin_alert", subject: mail.subject, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Account deletion warning (stories 36 and 45). Sent 7 days before the date.
 * Only pressing "keep my account" cancels; signing in alone does not.
 */
export async function sendAccountDeletionWarningEmail(params: {
  email: string
  name?: string
  username?: string
  deletionDate: string
  daysRemaining: number
  timeZone?: string | null
}) {
  const { email, name, deletionDate, daysRemaining, timeZone } = params
  const mail = deletionWarningEmail({ name, deletionDate, daysRemaining, timeZone })
  try {
    const { data: resendData } = await sendEmail("account_deletion_warning", {
      from: FROM_EMAIL,
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    })
    await logEmail({ recipientEmail: email, emailType: "account_deletion_warning", subject: mail.subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending account deletion warning email:", error)
    await logEmail({ recipientEmail: email, emailType: "account_deletion_warning", subject: mail.subject, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * "[owner] cancelled [title]" (stories 40 and 45). Goes to the same people
 * delete_trip() writes the in-app alert for. No button: the page is gone.
 */
export async function sendTripCancelledEmail(params: {
  email: string
  userId?: string
  owner: string | null
  title: string
  kind: string | null
}) {
  const mail = cancelledEmail({ owner: params.owner, title: params.title, kind: params.kind })
  try {
    const { data: resendData } = await sendEmail("trip_cancelled", {
      from: FROM_EMAIL,
      to: params.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    })
    await logEmail({ recipientEmail: params.email, emailType: "trip_cancelled", subject: mail.subject, status: "sent", resendId: resendData?.id, userId: params.userId })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending trip cancelled email:", error)
    await logEmail({ recipientEmail: params.email, emailType: "trip_cancelled", subject: mail.subject, status: "failed", errorMessage: error.message, userId: params.userId })
    return { success: false, error: error.message }
  }
}

/**
 * Send plan change receipt email (upgrade or downgrade confirmation)
 */
export async function sendPlanChangeReceiptEmail(
  email: string,
  changeType: "upgrade" | "downgrade",
  fromTier: string,
  toTier: string,
  chargeAmount: number,
  periodEnd: string | null
): Promise<{ success: boolean; error?: string }> {
  // Story 46: paid plans do not exist, so this email never sends (and is not logged).
  if (!BILLING_EMAILS_ENABLED) return { success: false, error: "billing emails are off" }

  const TIER_NAMES: Record<string, string> = { basic: "Basic", premium: "Premium", enterprise: "Enterprise" }
  const TIER_PRICES: Record<string, number> = { basic: 49, premium: 149, enterprise: 399 }

  const fromName = TIER_NAMES[fromTier] || fromTier
  const toName = TIER_NAMES[toTier] || toTier
  const newPrice = TIER_PRICES[toTier] || 0
  const isUpgrade = changeType === "upgrade"

  const { subject, preheader } = emailCopy(isUpgrade ? "plan_upgrade" : "plan_downgrade")

  const effectDate = periodEnd
    ? new Date(periodEnd).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    : "the start of your next billing period"

  try {
    const { data: resendData } = await sendEmail("plan_change_receipt", {
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead">
          <div class="stamp">${isUpgrade ? "UPGRADE RECEIPT" : "PLAN CHANGE"}</div>
          <h1>${isUpgrade ? "You've been upgraded!" : "Downgrade scheduled"}</h1>
          <p class="subtitle">${isUpgrade ? `Welcome to the ${escapeHtml(toName)} plan` : `Switching from ${escapeHtml(fromName)} to ${escapeHtml(toName)}`}</p>
        </div>

        <div class="body-content">
          <h2>Plan Change Summary</h2>

          <div class="info-card">
            <div class="detail-row">
              <span class="detail-label">Previous plan:</span> ${escapeHtml(fromName)} ($${TIER_PRICES[fromTier] || 0}/mo)
            </div>
            <div class="detail-row">
              <span class="detail-label">New plan:</span> ${escapeHtml(toName)} ($${newPrice}/mo)
            </div>
            ${isUpgrade && chargeAmount > 0 ? `
              <hr class="divider" style="margin: 14px 0;">
              <div class="detail-row">
                <span class="detail-label">Prorated charge today:</span> $${chargeAmount.toFixed(2)}
              </div>
            ` : ""}
            <div class="detail-row">
              <span class="detail-label">${isUpgrade ? "Effective:" : "Takes effect:"}</span> ${isUpgrade ? "Immediately" : escapeHtml(effectDate)}
            </div>
            <div class="detail-row">
              <span class="detail-label">Next monthly bill:</span> $${newPrice.toFixed(2)}/mo
            </div>
          </div>

          ${!isUpgrade ? `
            <p style="font-size: 14px; color: #6B6B6B;">
              You'll continue to enjoy all ${escapeHtml(fromName)} features until <strong>${escapeHtml(effectDate)}</strong>.
              After that, your plan will switch to ${escapeHtml(toName)} and your next bill will be $${newPrice}/mo.
            </p>
            <p style="font-size: 14px; color: #6B6B6B;">
              Changed your mind? You can cancel the downgrade anytime from your
              <a href="${APP_URL}/settings?section=business">account settings</a>.
            </p>
          ` : `
            <p style="font-size: 14px; color: #6B6B6B;">
              Your ${escapeHtml(toName)} features are now active. Explore your new capabilities from your
              <a href="${APP_URL}/business-profile">business dashboard</a>.
            </p>
          `}
        </div>
      `, "This is a confirmation of your plan change. If you did not make this change, please contact support.", preheader),
    })

    await logEmail({
      recipientEmail: email,
      emailType: "plan_change_receipt",
      subject,
      status: "sent",
      resendId: resendData?.id,
      metadata: { changeType, fromTier, toTier, chargeAmount },
    })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending plan change receipt email:", error)
    await logEmail({
      recipientEmail: email,
      emailType: "plan_change_receipt",
      subject,
      status: "failed",
      errorMessage: error.message,
    })
    return { success: false, error: error.message }
  }
}

// Marketing emails (what's new, event planning, season planning) live in
// lib/marketing-emails.ts, behind the pause and the unsubscribe rules (story 47).
