// Story 44: the two activity emails left after likes, follows and one-by-one
// answer and comment emails were removed.
//
//   * the evening digest: one per plan per day with answers or comments;
//   * a direct reply to your comment, at most once an hour per thread.
//
// Both use the shared shell (postcardEmail), so story 41's new layout reaches
// them with every other email. Copy follows the email voice rules: lowercase,
// no exclamation marks, no emoji, first name only, anything a person typed
// shown exactly as typed.

import { escapeHtml } from "@/lib/sanitize"
import { APP_URL, sendEmail, logEmail, postcardEmail, FROM_EMAIL } from "@/lib/email-notifications"

/** Where the switches for these emails live. */
export const notificationSettingsUrl = () => `${APP_URL}/settings?section=notifications`

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const firstName = (name: string | null | undefined) => (name || "").trim().split(/\s+/)[0] || ""
const greeting = (name: string | null | undefined) => (firstName(name) ? `hi ${firstName(name)},` : "hi,")

const BUTTON =
  "display:inline-block;background:#D4792C;color:#FCFAF8;padding:14px 32px;min-height:16px;text-decoration:none;border-radius:28px;font-weight:700;font-size:16px;"

function footer(settingsUrl: string, what: string) {
  return `<p style="margin:28px 0 0;font-size:13px;color:#8a7d70;line-height:1.6;">${escapeHtml(what)} <a href="${escapeHtml(settingsUrl)}" style="color:#8a7d70;">change this in settings</a>.</p>`
}

export function renderActivityDigestEmail(p: {
  name: string | null
  title: string
  line: string
  url: string
  settingsUrl?: string
}): RenderedEmail {
  const settingsUrl = p.settingsUrl || notificationSettingsUrl()
  const subject = `today on ${p.title}`
  const html = postcardEmail(`
    <div class="body-content" style="font-size:16px;line-height:1.6;">
      <p style="margin:0 0 16px;">${escapeHtml(greeting(p.name))}</p>
      <p style="margin:0 0 8px;color:#5C4F42;">today on ${escapeHtml(p.title)}:</p>
      <p style="margin:0 0 28px;font-size:20px;font-weight:700;color:#2B2B2B;">${escapeHtml(p.line)}</p>
      <p style="margin:0;"><a href="${escapeHtml(p.url)}" style="${BUTTON}">open the plan</a></p>
      ${footer(settingsUrl, "you get one of these a day, only on days something happens.")}
    </div>
  `)
  const text = [
    greeting(p.name),
    "",
    `today on ${p.title}:`,
    p.line,
    "",
    `open the plan: ${p.url}`,
    "",
    `you get one of these a day, only on days something happens. change this in settings: ${settingsUrl}`,
  ].join("\n")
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
  const subject = `${p.replierName} replied to your comment on ${p.title}`
  const html = postcardEmail(`
    <div class="body-content" style="font-size:16px;line-height:1.6;">
      <p style="margin:0 0 16px;">${escapeHtml(greeting(p.name))}</p>
      <p style="margin:0 0 12px;">${escapeHtml(p.replierName)} replied to your comment on ${escapeHtml(p.title)}:</p>
      <p style="margin:0 0 28px;padding:12px 16px;border-left:3px solid #D4792C;white-space:pre-wrap;">${escapeHtml(p.reply)}</p>
      <p style="margin:0;"><a href="${escapeHtml(p.url)}" style="${BUTTON}">reply</a></p>
      ${footer(settingsUrl, "you get at most one of these an hour for each conversation.")}
    </div>
  `)
  const text = [
    greeting(p.name),
    "",
    `${p.replierName} replied to your comment on ${p.title}:`,
    p.reply,
    "",
    `reply: ${p.url}`,
    "",
    `you get at most one of these an hour for each conversation. change this in settings: ${settingsUrl}`,
  ].join("\n")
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
