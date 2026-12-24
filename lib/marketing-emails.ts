/**
 * Marketing emails (story 47): "what's new", "got something coming up?" and
 * the season one. Paused until Sid approves new copy from the marketing plan.
 *
 * Every real send goes through sendMarketingEmail(), which refuses unless:
 *   - the pause is lifted (MARKETING_PAUSED below, changed in a reviewed PR);
 *     the one question (story 115) has its own copy and is not held by it
 *   - the recipient said yes to marketing emails; or, for the one question,
 *     was never asked, and has not been sent it before
 *   - the address has never bounced or complained
 *   - a postal address is set (MARKETING_POSTAL_ADDRESS)
 * and every email it sends has a one-click unsubscribe link, the
 * List-Unsubscribe and List-Unsubscribe-Post headers, the postal address in
 * the footer, and a plain-text version.
 *
 * The only exception is a test an admin sends to their own address from the
 * bulk email steps, so new copy can be checked in a real inbox while paused.
 */
import { escapeHtml } from "@/lib/sanitize"
import { FROM_EMAIL, logEmail, sendEmail } from "@/lib/email-notifications"
import { emailLayout } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { EMAIL_ORIGIN, START_URL } from "@/lib/email/links"
import { suppressedAmong } from "@/lib/email-suppression"
import { answerUrl, oneClickUnsubscribeUrl, unsubscribeUrl } from "@/lib/marketing-unsubscribe"

/** Lift only when Sid has approved the new copy. */
export const MARKETING_PAUSED = true

export function isMarketingPaused(): boolean {
  return MARKETING_PAUSED
}

/** The one question asks whether they want marketing emails, so it goes only to people never asked. */
export function isOneQuestion(template: unknown): boolean {
  return template === "one_question"
}

export const MARKETING_PAUSED_MESSAGE =
  "marketing emails are paused until new copy is approved. preview, dry run and a test to yourself still work"

/** The postal address CAN-SPAM asks for, set in Vercel. Null when unset. */
export function postalAddress(): string | null {
  const a = process.env.MARKETING_POSTAL_ADDRESS?.trim()
  return a ? a : null
}

// ── templates ─────────────────────────────────────────────────────────

export interface MarketingRenderInput {
  /** Whose answer the one question's buttons record. Without it they go nowhere (previews). */
  userId?: string
  name?: string | null
  unsubscribeUrl: string
  postalAddress: string | null
  now?: Date
}

export interface RenderedMarketingEmail {
  subject: string
  preheader: string
  html: string
  text: string
}

type Season = "winter" | "spring" | "summer" | "fall"

/** Northern-hemisphere meteorological seasons, from the send date. */
export function seasonFor(date: Date): Season {
  const m = date.getUTCMonth() // 0 = jan
  if (m === 11 || m <= 1) return "winter"
  if (m <= 4) return "spring"
  if (m <= 7) return "summer"
  return "fall"
}

interface Copy {
  /** Paragraphs, plain text. Escaped when turned into html. */
  paragraphs: string[]
  /** Optional plain list under the paragraphs. */
  list?: string[]
  button: { label: string; url: string }
  secondButton?: { label: string; url: string }
  /** Fills the season into the subject and preheader (lib/email/subjects.ts). */
  when?: string
}

function greeting(name?: string | null): string {
  const first = (name || "").trim().split(/\s+/)[0]
  return first ? `hi ${first},` : "hi,"
}

const SETTINGS_URL = `${EMAIL_ORIGIN}/settings?section=notifications`
const START = { label: "start something", url: START_URL }

const COPY: Record<MarketingTemplate, (now: Date, userId?: string) => Copy> = {
  one_question: (_now, userId) => ({
    paragraphs: ["we're about to start sending plans, trips and the odd birthday reminder. want them? one tap either way."],
    button: { label: "yes, send them", url: userId ? answerUrl(userId, "yes") : SETTINGS_URL },
    secondButton: { label: "no thanks", url: userId ? answerUrl(userId, "no") : SETTINGS_URL },
  }),
  whats_new: () => ({
    paragraphs: ["here's what you can do on tinerary now."],
    list: [
      "start a trip or an event. a trip is going somewhere, an event is staying in town.",
      "send one link. friends answer i'm in, maybe or can't with just a first name. no sign-up.",
      "find a plan you like on discover and steal it to make it yours.",
    ],
    button: START,
  }),
  event_planning: () => ({
    paragraphs: [
      "a birthday dinner, a game night, a weekend away. put it on tinerary, add people, and see who's in.",
      "friends answer with a first name. nobody has to sign up.",
    ],
    button: START,
  }),
  season_planning: (now) => {
    const season = seasonFor(now)
    return {
      when: season,
      paragraphs: [
        `${season} plans start with one link. start a trip or an event, send it to your people, and see who's in.`,
        "short on ideas? steal a plan from discover and make it yours.",
      ],
      button: START,
    }
  },
}

export type MarketingTemplate = "one_question" | "whats_new" | "event_planning" | "season_planning"

function whyYouGotThis(template: MarketingTemplate): string {
  return isOneQuestion(template)
    ? "you're getting this because you have a tinerary account. we only ask once."
    : "you're getting this because you turned on marketing emails from tinerary."
}

function footerHtml(template: MarketingTemplate, input: MarketingRenderInput): string {
  const address = input.postalAddress
    ? escapeHtml(input.postalAddress)
    : "[postal address not set. real sends are blocked until it is]"
  return [
    whyYouGotThis(template),
    `<br><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#5C4F42;text-decoration:underline;">unsubscribe</a> with one click.`,
    `<br>tinerary · ${address}`,
  ].join("")
}

function footerText(template: MarketingTemplate, input: MarketingRenderInput): string {
  const address = input.postalAddress || "[postal address not set]"
  return [
    whyYouGotThis(template),
    `unsubscribe with one click: ${input.unsubscribeUrl}`,
    `tinerary · ${address}`,
  ].join("\n")
}

function render(template: MarketingTemplate, input: MarketingRenderInput): RenderedMarketingEmail {
  const copy = COPY[template](input.now ?? new Date(), input.userId)
  const { subject, preheader } = emailCopy(template, { when: copy.when })
  const list = copy.list
    ? `<ul>${copy.list.map((li) => `<li>${escapeHtml(li)}</li>`).join("")}</ul>`
    : ""
  const body = [greeting(input.name), ...copy.paragraphs]
    .map((t) => `<p>${escapeHtml(t)}</p>`)
    .join("") + list

  // story 41's one layout; the compliance footer goes in its footer slot.
  const { html, text } = emailLayout({
    preheader,
    body,
    button: copy.button,
    secondButton: copy.secondButton,
    footerNote: footerHtml(template, input),
  })
  // The layout's text part turns the footer link into "unsubscribe (url)";
  // spell the footer out so the address and link read plainly.
  const plain = text.includes(input.unsubscribeUrl) ? text : `${text}\n\n${footerText(template, input)}`
  return { subject, preheader, html, text: plain }
}

export const MARKETING_TEMPLATES: Record<
  MarketingTemplate,
  { label: string; render: (input: MarketingRenderInput) => RenderedMarketingEmail }
> = {
  one_question: { label: "one question: do you want marketing emails?", render: (i) => render("one_question", i) },
  whats_new: { label: "what's new", render: (i) => render("whats_new", i) },
  event_planning: { label: "got an event coming up", render: (i) => render("event_planning", i) },
  season_planning: { label: "season planning", render: (i) => render("season_planning", i) },
}

export function isMarketingTemplate(value: unknown): value is MarketingTemplate {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(MARKETING_TEMPLATES, value)
}

// ── sending ───────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

async function serviceDb(): Promise<Db> {
  const { createServiceRoleClient } = await import("@/utils/supabase/server")
  return createServiceRoleClient()
}

export interface SendMarketingParams {
  template: MarketingTemplate
  /** Whose unsubscribe link goes in the email. For a test, the admin's id. */
  userId: string
  /** A test to an admin's own address: skips the pause and the consent check. */
  test?: { email: string; name?: string | null }
  /** Only tests pass this; real sends read isMarketingPaused(). */
  paused?: boolean
  db?: Db
}

export async function sendMarketingEmail(
  params: SendMarketingParams,
): Promise<{ success: boolean; error?: string }> {
  const { template, userId, test } = params
  const paused = params.paused ?? isMarketingPaused()
  const address = postalAddress()

  let email: string
  let name: string | null = null
  const question = isOneQuestion(template)
  const db: Db = test ? null : (params.db ?? (await serviceDb()))

  if (test) {
    email = test.email
    name = test.name ?? null
  } else {
    if (paused && !question) return { success: false, error: MARKETING_PAUSED_MESSAGE }
    if (!address) {
      return { success: false, error: "no postal address set (MARKETING_POSTAL_ADDRESS), so nothing was sent" }
    }
    // Service role client: the real address and their answer.
    const { data: person } = await db
      .from("profiles")
      .select("id, email, name, marketing_choice, marketing_asked_at")
      .eq("id", userId)
      .maybeSingle()
    if (!person?.email) return { success: false, error: "no email address for this person" }
    if (question ? person.marketing_choice !== "not asked" : person.marketing_choice !== "yes") {
      return { success: false, error: question ? "this person already answered" : "this person has marketing emails off" }
    }
    if (question && person.marketing_asked_at) return { success: false, error: "this person was already asked" }
    // Story 50's suppression list: hard bounces, complaints, repeated bounces.
    let blocked: Set<string>
    try {
      blocked = await suppressedAmong(db, [person.email])
    } catch {
      return { success: false, error: "couldn't check the suppression list, so nothing was sent" }
    }
    if (blocked.size > 0) {
      return { success: false, error: "this address bounced or complained before" }
    }
    email = person.email
    name = person.name ?? null

    if (question) {
      // Marked before sending, by whoever gets there first, so nobody is ever
      // asked twice, even if two sends run at once or this one dies halfway.
      // Service role client.
      const { data: claimed, error } = await db
        .from("profiles")
        .update({ marketing_asked_at: new Date().toISOString() })
        .eq("id", userId)
        .eq("marketing_choice", "not asked")
        .is("marketing_asked_at", null)
        .select("id")
      if (error) return { success: false, error: "couldn't mark this person as asked, so nothing was sent" }
      if (!claimed?.length) return { success: false, error: "this person was already asked" }
    }
  }

  const { subject, html, text } = MARKETING_TEMPLATES[template].render({
    userId,
    name,
    unsubscribeUrl: unsubscribeUrl(userId),
    postalAddress: address,
  })

  try {
    // sendEmail checks the suppression list again, for tests too.
    const { data } = await sendEmail(template, {
      from: FROM_EMAIL,
      to: email,
      subject,
      html,
      text,
      headers: {
        "List-Unsubscribe": `<${oneClickUnsubscribeUrl(userId)}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    })
    await logEmail({
      recipientEmail: email,
      emailType: template,
      subject,
      status: "sent",
      resendId: data?.id,
      userId,
      metadata: test ? { test: true } : {},
    })
    return { success: true }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "unknown error"
    console.error(`Error sending ${template} email:`, error)
    await logEmail({ recipientEmail: email, emailType: template, subject, status: "failed", errorMessage: message, userId })
    return { success: false, error: message }
  }
}
