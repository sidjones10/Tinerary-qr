/**
 * Service notices (story 104): emails existing accounts get because something
 * about their account or our terms changed. Not marketing, so they go to
 * everyone with an email, not only people with marketing emails on (lib/bulk-email.ts skips anyone
 * who already agreed to the current terms, and our test accounts), and
 * the marketing pause and postal address rules don't hold them back. The
 * suppression list (story 50) still does.
 *
 * They go out only through /api/admin/bulk-email: preview, a test to the
 * admin's own address, a dry run, and the recipient count typed back.
 */

import { escapeHtml } from "@/lib/sanitize"
import { FROM_EMAIL, logEmail, sendEmail } from "@/lib/email-notifications"
import { emailLayout } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { EMAIL_ORIGIN } from "@/lib/email/links"
import { suppressedAmong } from "@/lib/email-suppression"
import { LEGAL_CONTACT, LEGAL_EFFECTIVE } from "@/lib/legal/meta"

export type NoticeTemplate = "terms_update"

export interface NoticeRenderInput {
  name?: string | null
}

export interface RenderedNoticeEmail {
  subject: string
  preheader: string
  html: string
  text: string
}

function greeting(name?: string | null): string {
  const first = (name || "").trim().split(/\s+/)[0]
  return first ? `hi ${first},` : "hi,"
}

const TERMS_URL = `${EMAIL_ORIGIN}/terms`
const PRIVACY_URL = `${EMAIL_ORIGIN}/privacy`

function renderTermsUpdate(input: NoticeRenderInput): RenderedNoticeEmail {
  const { subject, preheader } = emailCopy("terms_update")
  const p = (t: string) => `<p>${escapeHtml(t)}</p>`
  const list = [
    "you must now be 18 or older to use tinerary. it was 13. if you’re under 18, please delete your account in settings.",
    "tinerary is free. there is nothing to buy on it today. if that changes, we will tell you first.",
    "we took out paid plans, bookings, payments and location tracking. tinerary has none of them.",
    "we now say plainly who sees what: anyone with a plan’s link sees the whole plan, and public plans show the area only.",
    "disputes in the united states of america still go to arbitration in san antonio. the new terms say each person’s claim is handled on its own, and that either side can use small claims court instead.",
    "we list every email we send and how to stop each one, and how deleting a plan or your account works.",
    "when you make a plan, we suggest stops from other people’s public plans. what you make, open, save, steal and search for on tinerary helps choose them. you can turn that part off in settings, privacy.",
  ]
  const body = [
    p(greeting(input.name)),
    p(`we rewrote tinerary’s terms and privacy page so they describe what tinerary really does. the new versions take effect on ${LEGAL_EFFECTIVE}.`),
    `<ul>${list.map((li) => `<li>${escapeHtml(li)}</li>`).join("")}</ul>`,
    p(`you don’t need to do anything. if you keep using tinerary after ${LEGAL_EFFECTIVE}, the new terms apply. if you’d rather not, you can delete your account in settings.`),
  ].join("")
  const footerNote = [
    `<a href="${escapeHtml(PRIVACY_URL)}" style="color:#5C4F42;text-decoration:underline;">read the privacy page</a>`,
    `<br>questions? write to ${escapeHtml(LEGAL_CONTACT)}.`,
    `<br>you’re getting this because you have a tinerary account. we send these only when our terms or privacy page change.`,
  ].join("")
  const { html, text } = emailLayout({
    preheader,
    body,
    button: { label: "read the terms", url: TERMS_URL },
    footerNote,
  })
  const plain = text.includes(PRIVACY_URL) ? text : `${text}\n\nread the privacy page: ${PRIVACY_URL}`
  return { subject, preheader, html, text: plain }
}

export const NOTICE_TEMPLATES: Record<
  NoticeTemplate,
  { label: string; render: (input: NoticeRenderInput) => RenderedNoticeEmail }
> = {
  terms_update: { label: "terms and privacy changed (accounts from before the change)", render: renderTermsUpdate },
}

export function isNoticeTemplate(value: unknown): value is NoticeTemplate {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(NOTICE_TEMPLATES, value)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

async function serviceDb(): Promise<Db> {
  const { createServiceRoleClient } = await import("@/utils/supabase/server")
  return createServiceRoleClient()
}

export interface SendNoticeParams {
  template: NoticeTemplate
  userId: string
  /** A test to an admin's own address. */
  test?: { email: string; name?: string | null }
  db?: Db
}

export async function sendNoticeEmail(params: SendNoticeParams): Promise<{ success: boolean; error?: string }> {
  const { template, userId, test } = params
  let email: string
  let name: string | null = null

  if (test) {
    email = test.email
    name = test.name ?? null
  } else {
    const db = params.db ?? (await serviceDb())
    // Service role client: the real address.
    const { data: person } = await db.from("profiles").select("id, email, name").eq("id", userId).maybeSingle()
    if (!person?.email) return { success: false, error: "no email address for this person" }
    let blocked: Set<string>
    try {
      blocked = await suppressedAmong(db, [person.email])
    } catch {
      return { success: false, error: "couldn't check the suppression list, so nothing was sent" }
    }
    if (blocked.size > 0) return { success: false, error: "this address bounced or complained before" }
    email = person.email
    name = person.name ?? null
  }

  const { subject, html, text } = NOTICE_TEMPLATES[template].render({ name })
  try {
    // sendEmail checks the suppression list again, for tests too.
    const { data } = await sendEmail(template, { from: FROM_EMAIL, to: email, subject, html, text })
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
