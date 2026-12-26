/**
 * Story 48: every email the admin preview can show, rendered by calling the
 * real send function with sample data inside captureEmails(). Nothing is sent
 * or logged, and the preview can never drift from what users receive: when a
 * template changes, the preview changes with it.
 *
 * If you rename, merge or remove a send function, update its entry here.
 * Billing emails are left out on purpose (story 46): paid plans don't exist.
 */
import * as email from "@/lib/email-notifications"
import { sendNoticeEmail } from "@/lib/notice-emails"
import * as activity from "@/lib/activity-emails"
import { sendMarketingEmail, type MarketingTemplate } from "@/lib/marketing-emails"
import { digestLine } from "@/lib/activity-digest"
import { SAMPLE_INVITE } from "@/lib/invite-email"

/** Sample recipient. Previews never leave the server, and a test send replaces it. */
const TO = "preview@example.com"

const SAMPLE = {
  name: "alex",
  inviter: "jordan",
  title: "weekend in barcelona",
  date: "2027-03-14",
  dateLabel: "sat, mar 14",
  place: "barcelona",
  itineraryId: "00000000-0000-4000-8000-000000000000",
  comment: "count me in for the market on saturday.",
}

function marketing(template: MarketingTemplate, to: string) {
  return sendMarketingEmail({ template, userId: "preview", test: { email: to, name: SAMPLE.name } })
}

export interface PreviewTemplate {
  label: string
  send: (to: string) => Promise<unknown>
}

export const PREVIEW_TEMPLATES: Record<string, PreviewTemplate> = {
  welcome: { label: "welcome", send: (to) => email.sendWelcomeEmail(to, SAMPLE.name) },
  // One invite for everyone, account or not (story 42).
  eventInvite: { label: "invite", send: (to) => email.sendInviteEmail({ recipientEmail: to, ...SAMPLE_INVITE }) },
  countdownReminder: {
    label: "day-before reminder",
    send: (to) =>
      email.sendCountdownReminderEmail({
        email: to,
        itineraryId: SAMPLE.itineraryId,
        name: SAMPLE.name,
        title: SAMPLE.title,
        kind: "trip",
        date: "saturday, march 14",
        place: SAMPLE.place,
        stops: [
          { title: "breakfast at the market", time: "9:00 am", location: "la boqueria" },
          { title: "sagrada familia", time: "11:30 am", location: null },
        ],
        planUrl: `${email.APP_URL}/p/sample`,
        printUrl: `${email.APP_URL}/itinerary/${SAMPLE.itineraryId}/print`,
      }),
  },
  activityDigest: {
    label: "evening digest",
    send: (to) =>
      activity.sendActivityDigestEmail({
        to,
        itineraryId: SAMPLE.itineraryId,
        name: SAMPLE.name,
        title: SAMPLE.title,
        line: digestLine({ going: 3, maybe: 0, cant: 1, comments: 2 }) ?? "",
        url: `${email.APP_URL}/p/sample`,
      }),
  },
  commentReply: {
    label: "reply to your comment",
    send: (to) =>
      activity.sendCommentReplyEmail({
        to,
        itineraryId: SAMPLE.itineraryId,
        commentId: "sample-comment",
        name: SAMPLE.name,
        replierName: SAMPLE.inviter,
        title: SAMPLE.title,
        reply: SAMPLE.comment,
        url: `${email.APP_URL}/p/sample`,
      }),
  },
  cohostAdded: {
    label: "made a co-host",
    send: (to) => email.sendCohostEmail({ recipientEmail: to, ownerName: SAMPLE.inviter, trip: { id: SAMPLE.itineraryId, slug: "sample", title: SAMPLE.title } }),
  },
  passwordReset: { label: "password reset", send: (to) => email.sendPasswordResetEmail(to, `${email.APP_URL}/auth/confirm?token_hash=sample&type=recovery`) },
  signInLink: {
    label: "sign-in link",
    send: (to) => email.sendSignInLinkEmail({ email: to, tokenHash: "sample-token", next: "/", reason: "sign-in" }),
  },
  signInAlert: {
    label: "new sign-in",
    send: (to) =>
      email.sendSignInAlertEmail({
        email: to,
        name: SAMPLE.name,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
        revokeToken: "sample-token",
        signInTime: "2027-03-10T18:30:00Z",
        timeZone: "America/Chicago",
      }),
  },
  accountDeletion: {
    label: "account deletion",
    send: (to) =>
      email.sendAccountDeletionWarningEmail({
        email: to,
        name: SAMPLE.name,
        deletionDate: "2027-03-23T15:00:00Z",
        daysRemaining: 7,
        timeZone: "America/Chicago",
      }),
  },
  tripCancelled: {
    label: "trip cancelled",
    send: (to) => email.sendTripCancelledEmail({ email: to, owner: SAMPLE.inviter, title: SAMPLE.title, kind: "trip" }),
  },
  // Story 47: marketing emails render through the same sender as a real
  // send (an admin test), with a sample unsubscribe link. Paused for users.
  oneQuestion: { label: "one question (asked once, of people never asked)", send: (to) => marketing("one_question", to) },
  whatsNew: { label: "what's new (marketing, paused)", send: (to) => marketing("whats_new", to) },
  eventPlanning: { label: "got an event coming up (marketing, paused)", send: (to) => marketing("event_planning", to) },
  seasonPlanning: { label: "season planning (marketing, paused)", send: (to) => marketing("season_planning", to) },
  // Story 104: service notice to every account, sent only from the bulk email flow.
  termsUpdate: {
    label: "terms and privacy changed (notice to every account)",
    send: (to) => sendNoticeEmail({ template: "terms_update", userId: "preview", test: { email: to, name: SAMPLE.name } }),
  },
}

/** Render one template as it would be sent, without sending or logging it. */
export async function renderPreview(id: string): Promise<email.CapturedEmail | null> {
  const entry = Object.prototype.hasOwnProperty.call(PREVIEW_TEMPLATES, id) ? PREVIEW_TEMPLATES[id] : null
  if (!entry) return null
  const [captured] = await email.captureEmails(() => entry.send(TO))
  return captured ?? null
}
