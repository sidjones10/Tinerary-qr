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
import * as activity from "@/lib/activity-emails"
import { digestLine } from "@/lib/activity-digest"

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

export interface PreviewTemplate {
  label: string
  send: (to: string) => Promise<unknown>
}

export const PREVIEW_TEMPLATES: Record<string, PreviewTemplate> = {
  welcome: { label: "welcome", send: (to) => email.sendWelcomeEmail(to, SAMPLE.name) },
  eventInvite: {
    label: "invite (has an account)",
    send: (to) =>
      email.sendEventInviteEmail(to, SAMPLE.name, SAMPLE.title, SAMPLE.dateLabel, SAMPLE.place, SAMPLE.inviter, SAMPLE.itineraryId),
  },
  invitation: {
    label: "invite (no account)",
    send: (to) =>
      email.sendInvitationEmail({
        recipientEmail: to,
        inviterName: SAMPLE.inviter,
        itineraryTitle: SAMPLE.title,
        itineraryId: SAMPLE.itineraryId,
        eventDate: SAMPLE.dateLabel,
        eventLocation: SAMPLE.place,
      }),
  },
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
  whatsNew: { label: "what's new", send: (to) => email.sendWhatsNewEmail({ email: to, name: SAMPLE.name }) },
  eventPlanning: {
    label: "new event coming up?",
    send: (to) => email.sendEventPlanningEmail({ email: to, name: SAMPLE.name }),
  },
  summerPlanning: { label: "seasonal", send: (to) => email.sendSummerPlanningEmail({ email: to, name: SAMPLE.name }) },
}

/** Render one template as it would be sent, without sending or logging it. */
export async function renderPreview(id: string): Promise<email.CapturedEmail | null> {
  const entry = Object.prototype.hasOwnProperty.call(PREVIEW_TEMPLATES, id) ? PREVIEW_TEMPLATES[id] : null
  if (!entry) return null
  const [captured] = await email.captureEmails(() => entry.send(TO))
  return captured ?? null
}
