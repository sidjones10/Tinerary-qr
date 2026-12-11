/**
 * Every email's subject and preheader, in one place so Sid can review them
 * (story 41). Keys match email_logs.email_type.
 *
 * Voice rules for all email copy:
 * - lowercase like the site; only what a user typed keeps its capitals
 * - no exclamation marks, no emoji
 * - greet by first name only ("hi alex,") or not at all
 * - American spelling ("organize")
 * - "trip" or "event" by type, never "itinerary"
 * - answers are "i'm in", "maybe", "can't"
 *
 * Values that a user typed (names, titles) are passed in raw. Subjects are
 * plain text, so they need no escaping; the HTML layout escapes the
 * preheader itself.
 */

export interface EmailVars {
  /** Someone's first or display name: the follower, the commenter, the guest. */
  name?: string
  /** The trip or event title, as typed. */
  title?: string
  /** Who sent the invite. */
  inviter?: string
  /** "tomorrow", "in 3 days" */
  when?: string
  days?: number
  /** "i'm in", "maybe" or "can't" */
  answer?: string
  /** "trip" or "event" */
  kind?: string
}

type Line = string | ((v: EmailVars) => string)

export interface EmailCopy {
  subject: Line
  preheader: Line
}

export const EMAIL_COPY = {
  welcome: {
    subject: "you're in",
    preheader: "start something, send the link, or steal a trip.",
  },
  sign_in_link: {
    subject: "your tinerary sign-in link",
    preheader: "one tap signs you in, on any device. no password needed.",
  },
  sign_in_link_first_plan: {
    subject: "your tinerary sign-in link",
    preheader: "your plan is saved. this link signs you back in.",
  },
  sign_in_link_finish_plan: {
    subject: "finish sending your plan",
    preheader: "open this on any device. your plan is ready to send.",
  },
  event_invite: {
    subject: (v) => `${v.inviter} invited you to ${v.title}`,
    preheader: "answer i'm in, maybe or can't. no sign-up, just a first name.",
  },
  invitation: {
    subject: (v) => `${v.inviter} invited you to ${v.title}`,
    preheader: "answer i'm in, maybe or can't. no sign-up, just a first name.",
  },
  countdown_reminder: {
    subject: (v) => `${v.title} is ${v.when}`,
    preheader: "the date, the place and the plan, in one place.",
  },
  event_reminder: {
    subject: (v) => `${v.title} is ${v.when}`,
    preheader: "the date, the place and the plan, in one place.",
  },
  event_started: {
    subject: (v) => `${v.title} starts today`,
    preheader: "open the plan for today's stops.",
  },
  new_follower: {
    subject: (v) => `${v.name} followed you`,
    preheader: "see their trips and events.",
  },
  new_like: {
    subject: (v) => `${v.name} liked ${v.title}`,
    preheader: "see your plan.",
  },
  new_comment: {
    subject: (v) => `${v.name} commented on ${v.title}`,
    preheader: "read it and reply on the plan.",
  },
  rsvp_notification: {
    subject: (v) => `${v.name} answered "${v.answer}" to ${v.title}`,
    preheader: "see who's in.",
  },
  password_reset: {
    subject: "reset your password",
    preheader: "this link expires in 1 hour. if you didn't ask for this, ignore it.",
  },
  signin_alert: {
    subject: "new sign-in to your tinerary account",
    preheader: "if that wasn't you, sign out everywhere.",
  },
  account_deletion_warning: {
    subject: (v) => `your tinerary account will be deleted in ${v.days} days`,
    preheader: "to keep it, sign in and press \"keep my account\".",
  },
  plan_upgrade: {
    subject: "your plan changed",
    preheader: "the details of your plan change.",
  },
  plan_downgrade: {
    subject: "your plan change is scheduled",
    preheader: "the details of your plan change.",
  },
  whats_new: {
    subject: "what's new on tinerary",
    preheader: "what changed since you last looked.",
  },
  summer_planning: {
    subject: "where are you going next",
    preheader: "start a trip and send the link to your people.",
  },
  event_planning: {
    subject: "got an event coming up",
    preheader: "start an event and send the link. friends answer with a first name.",
  },
} satisfies Record<string, EmailCopy>

export type EmailType = keyof typeof EMAIL_COPY

function line(value: Line, vars: EmailVars): string {
  return typeof value === "function" ? value(vars) : value
}

/** The subject and preheader for one email, with its values filled in. */
export function emailCopy(type: EmailType, vars: EmailVars = {}): { subject: string; preheader: string } {
  const entry: EmailCopy = EMAIL_COPY[type]
  return { subject: line(entry.subject, vars), preheader: line(entry.preheader, vars) }
}
