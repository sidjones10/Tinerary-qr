// Story 44: the two activity emails left after likes, follows and one-by-one
// answer and comment emails were removed.
//
//   * the evening digest: one per plan per day with answers or comments;
//   * a direct reply to your comment, at most once an hour per thread.
//
// Both are built on the one email layout (story 41, lib/email/layout.ts),
// with their subject and preheader in lib/email/subjects.ts. Copy follows
// the email voice rules: lowercase, no exclamation marks, no emoji, first
// name only, anything a person typed shown exactly as typed.

import { escapeHtml } from "@/lib/sanitize"
import { APP_URL, sendEmail, logEmail, FROM_EMAIL } from "@/lib/email-notifications"
import { emailLayout } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"

/** Where the switches for these emails live. */
export const notificationSettingsUrl = () => `${APP_URL}/settings?section=notifications`

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const firstName = (name: string | null | undefined) => (name || "").trim().split(/\s+/)[0] || ""
const greeting = (name: string | null | undefined) => (firstName(name) ? `hi ${firstName(name)},` : "hi,")

function footerNote(settingsUrl: string, why: string) {
  return `${escapeHtml(why)} <a href="${escapeHtml(settingsUrl)}">change this in settings</a>.`
}

export function renderActivityDigestEmail(p: {
  name: string | null
  title: string
  line: string
  url: string
  settingsUrl?: string
}): RenderedEmail {
  const settingsUrl = p.settingsUrl || notificationSettingsUrl()
  const { subject, preheader } = emailCopy("activity_digest", { title: p.title })
  const { html, text } = emailLayout({
    preheader,
    heading: `today on ${p.title}`,
    body: `<p>${escapeHtml(greeting(p.name))}</p><p><strong>${escapeHtml(p.line)}</strong></p>`,
    button: { label: "open the plan", url: p.url },
    footerNote: footerNote(settingsUrl, "you get one of these a day, only on days something happens."),
  })
  return { subject, html, text }
}

export function renderCommentReplyEmail(p: {
  name: string | null
  replierName: string
  title: string
  reply: string
  url: string
  settingsUrl?: string
}): RenderedEmail {
  const settingsUrl = p.settingsUrl || notificationSettingsUrl()
  const { subject, preheader } = emailCopy("comment_reply", { name: p.replierName, title: p.title })
  const { html, text } = emailLayout({
    preheader,
    heading: `${p.replierName} replied to you`,
    body: `<p>${escapeHtml(greeting(p.name))}</p><p>${escapeHtml(p.replierName)} replied to your comment on ${escapeHtml(p.title)}:</p><p style="white-space:pre-wrap;">${escapeHtml(p.reply)}</p>`,
    button: { label: "reply", url: p.url },
    footerNote: footerNote(settingsUrl, "you get at most one of these an hour for each conversation."),
  })
  return { subject, html, text }
}

async function send(to: string, email: RenderedEmail, emailType: string, userId: string | undefined, metadata: Record<string, unknown>) {
  try {
    // sendEmail holds back addresses on the suppression list (story 50).
    const { data } = await sendEmail(emailType, {
      from: FROM_EMAIL,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    })
    await logEmail({ recipientEmail: to, emailType, subject: email.subject, status: "sent", resendId: data?.id, userId, metadata })
    return { success: true as const }
  } catch (error: any) {
    console.error(`Error sending ${emailType} email:`, error)
    await logEmail({ recipientEmail: to, emailType, subject: email.subject, status: "failed", errorMessage: error?.message, userId, metadata })
    return { success: false as const, error: String(error?.message || error) }
  }
}

export function sendActivityDigestEmail(p: {
  to: string
  userId?: string
  itineraryId: string
  name: string | null
  title: string
  line: string
  url: string
}) {
  return send(p.to, renderActivityDigestEmail(p), "activity_digest", p.userId, { itineraryId: p.itineraryId })
}

export function sendCommentReplyEmail(p: {
  to: string
  userId?: string
  itineraryId: string
  commentId: string
  name: string | null
  replierName: string
  title: string
  reply: string
  url: string
}) {
  return send(p.to, renderCommentReplyEmail(p), "comment_reply", p.userId, { itineraryId: p.itineraryId, commentId: p.commentId })
}
