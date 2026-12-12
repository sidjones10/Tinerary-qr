/**
 * Alerts: one place for what they say, how they are grouped on /notifications
 * and which of them the menu badge counts.
 *
 * Wording rules: lowercase, no emoji, no exclamation marks. "trip" for going
 * somewhere, "event" for staying in town.
 */

export interface AlertLike {
  type?: string | null
  metadata?: Record<string, unknown> | null
}

export interface AlertText {
  title: string
  message: string
}

/** The filter chips on /notifications, in order. */
export const ALERT_FILTERS = [
  { key: "all", label: "all" },
  { key: "invites", label: "invites" },
  { key: "activity", label: "activity" },
] as const
export type AlertFilter = (typeof ALERT_FILTERS)[number]["key"]

/** Alert types the menu badge counts: invites, and answers to your own trips and events. */
export const BADGE_TYPES = ["invitation", "itinerary_rsvp"] as const

/** Alert types under "activity": what other people did with your trips, events or profile. */
const ACTIVITY_TYPES = new Set([
  "itinerary_rsvp",
  "new_comment",
  "comment_reply",
  "like",
  "follower",
  "share",
  "view_milestone",
  "mention",
])

/** A reminder is a system alert that says which reminder it is. */
export function isReminder(alert: AlertLike): boolean {
  return !!alert.metadata && typeof alert.metadata === "object" && "reminderType" in alert.metadata
}

/** Whether the menu badge counts this alert: unread invites and answers only, never reminders. */
export function countsForBadge(alert: AlertLike): boolean {
  return (BADGE_TYPES as readonly string[]).includes(alert.type ?? "") && !isReminder(alert)
}

/** Whether an alert shows under a filter chip. "all" shows everything, reminders included. */
export function matchesFilter(alert: AlertLike, filter: AlertFilter): boolean {
  if (filter === "all") return true
  if (isReminder(alert)) return false
  if (filter === "invites") return alert.type === "invitation"
  return ACTIVITY_TYPES.has(alert.type ?? "")
}

// Pictographs, flags, keycaps, variation selectors and joiners.
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu

/**
 * Text of an alert as the page shows it. Older rows were written with emoji
 * and exclamation marks; they are kept as they are in the database and
 * cleaned here.
 *
 * The page no longer lowercases alerts, because they carry titles and names
 * people typed. Alerts written today are already lowercase copy around those
 * names. Older ones open with capitalised copy ("New like on your trip",
 * "Your trip ..."): their wording is lowercased here, and a title in quotes
 * inside them is left exactly as typed.
 */
export function displayAlertText(text: string | null | undefined, part: "title" | "message" = "message"): string {
  const clean = (text ?? "")
    .replace(EMOJI, "")
    .replace(/\s*have an amazing time[.!]*/gi, "")
    .replace(/\s*get ready[.!]*/gi, "")
    .replace(/^your activity in /i, "a stop in ")
    // Story 65: alerts stored before "add people" replaced "send the link".
    .replace(/\bsend the link to your friends\./gi, "add your people.")
    .replace(/!+/g, part === "title" ? "" : ".")
    .replace(/\.{2,}(?!\.)/g, (dots) => (dots.length === 3 ? dots : "."))
    .replace(/\s+/g, " ")
    .trim()
  return lowerOldCopy(part === "title" ? clean.replace(/[.\s]+$/, "") : clean)
}

// How alerts written before the copy went lowercase begin.
const OLD_OPENING = /^(New|Your|You|You're|Someone|Welcome|Reminder|Don't|Trip|Event|Itinerary|Invitation|Upcoming|Thanks|Congratulations|A|An|The|It's|Time|Get|Check|Ready|Have)\b/
const IN_QUOTES = /("[^"]*"|“[^”]*”)/

function lowerOldCopy(text: string): string {
  if (!OLD_OPENING.test(text)) return text
  return text
    .split(IN_QUOTES)
    .map((piece, i) => (i % 2 === 1 ? piece : piece.toLowerCase()))
    .join("")
}

const noun = (kind?: string | null) => (kind === "event" ? "event" : "trip")
const quoted = (title: string) => `"${title}"`

/**
 * What the owner is told after sending. A private one says the link is
 * ready; only a public one says it is public.
 */
export function sentAlert(input: { title: string; isPublic: boolean; showOnDiscover: boolean }): AlertText {
  if (input.isPublic && input.showOnDiscover) {
    return { title: "it's public", message: `${quoted(input.title)} is public on discover, and your link is ready to send.` }
  }
  return { title: "your link is ready", message: `${quoted(input.title)} is ready. add your people.` }
}

/** Someone answered: in, maybe, or can't make it. */
export function answerAlert(input: { name: string; status: string; title: string }): AlertText {
  const name = input.name || "someone"
  const said =
    input.status === "accepted" || input.status === "going"
      ? "is in"
      : input.status === "declined"
        ? "can't make it"
        : "said maybe"
  return { title: `${name} ${said}`, message: `for ${quoted(input.title)}` }
}

export function inviteAlert(input: { sender?: string | null; title: string }): AlertText {
  return { title: "you're invited", message: `${input.sender || "someone"} invited you to ${quoted(input.title)}` }
}

/** The one reminder a trip or event gets: the day before it starts. */
export function dayBeforeAlert(input: { title: string; kind?: string | null }): AlertText {
  return { title: `${quoted(input.title)} is tomorrow`, message: `your ${noun(input.kind)} starts tomorrow.` }
}

/** The one push a stop gets, 20 minutes before it starts (story 43). Push only: never stored as an alert row. */
export function stopPushAlert(input: { stop: string; title: string }): AlertText {
  return { title: `${quoted(input.stop)} in 20 minutes`, message: `in ${quoted(input.title)}.` }
}

export function coverPromptAlert(input: { title: string; kind?: string | null }): AlertText {
  return {
    title: "add a cover photo",
    message: `${quoted(input.title)} is over. add a photo from the ${noun(input.kind)} as its cover.`,
  }
}

export function commentAlert(input: { name: string; title?: string | null; preview: string }): AlertText {
  const preview = input.preview.length > 100 ? `${input.preview.substring(0, 100)}...` : input.preview
  return {
    title: `${input.name || "someone"} commented on ${input.title ? quoted(input.title) : "your trip"}`,
    message: preview,
  }
}

export function followerAlert(input: { name: string; username?: string | null }): AlertText {
  return { title: `${input.name || "someone"} started following you`, message: input.username ? `@${input.username}` : "" }
}

export function likeAlert(input: { name: string; title: string }): AlertText {
  return { title: `${input.name || "someone"} liked ${quoted(input.title)}`, message: "" }
}

export function viewsAlert(input: { views: number; title: string }): AlertText {
  const count = input.views.toLocaleString("en-US")
  return { title: `${count} views`, message: `${quoted(input.title)} has reached ${count} views.` }
}

export function mentionAlert(input: { business: string; title: string; by?: string | null }): AlertText {
  return {
    title: "your business was mentioned",
    message: `${quoted(input.business)} was mentioned in ${quoted(input.title)}${input.by ? ` by @${input.by}` : ""}.`,
  }
}

export const WELCOME_ALERT: AlertText = {
  title: "welcome to tinerary",
  message: "start a trip or an event, then add your people.",
}

export interface StoredAlert extends AlertLike {
  title?: string | null
  message?: string | null
}

const OLD_SENT_TITLE = /^(?:(?:trip|event|itinerary) published|congratulations on your first post)\W*$/i
const OLD_SENT_MESSAGE = /^your (?:trip|event|itinerary) "([\s\S]*)" (?:has been successfully published|is now live)/i
const OLD_COVER_TITLE = /^update your (?:trip|event) cover\W*$/i
const OLD_COVER_MESSAGE = /^your (trip|event) "([\s\S]*)" has ended/i
const OLD_DAY_BEFORE_TITLE = /^1 day until your (trip|event)\W*$/i
const OLD_DAY_BEFORE_MESSAGE = /^"([\s\S]*)" starts in 1 day/
const OLD_ANSWER_TITLE = /^rsvp: (.+) (accepted|tentative|maybe|declined)$/i
const LAST_QUOTED = /"([\s\S]*)"\s*$/
const OLD_INVITE_TITLE = /^(?:trip|event|itinerary) invitation$/i
const OLD_INVITE_MESSAGE = /^([\s\S]*) invited you to join "([\s\S]*)"$/
const OLD_LIKE_TITLE = /^new like on your (?:trip|event|itinerary)$/i
const OLD_LIKE_MESSAGE = /^([\s\S]*) liked "([\s\S]*)"$/

/**
 * What an alert says on screen. Alerts written before story 22 are shown
 * through today's templates ("your link is ready", "add a cover photo",
 * "dani is in" ...); the stored rows are never rewritten. Anything else is
 * cleaned by displayAlertText. Titles and names inside old rows are kept
 * exactly as typed.
 */
export function alertText(alert: StoredAlert): AlertText {
  const rawTitle = alert.title ?? ""
  const rawMessage = alert.message ?? ""
  const title = rawTitle.replace(EMOJI, "").replace(/\s+/g, " ").trim()
  const message = rawMessage.trim()
  const reminderType =
    alert.metadata && typeof alert.metadata === "object" ? (alert.metadata as Record<string, unknown>).reminderType : undefined

  let m: RegExpMatchArray | null

  if (OLD_SENT_TITLE.test(title) && (m = message.match(OLD_SENT_MESSAGE))) {
    return sentAlert({ title: m[1], isPublic: false, showOnDiscover: false })
  }
  if (OLD_COVER_TITLE.test(title) && (m = message.match(OLD_COVER_MESSAGE))) {
    return coverPromptAlert({ title: m[2], kind: m[1].toLowerCase() })
  }
  if ((reminderType === undefined || reminderType === "1_day") && (m = title.match(OLD_DAY_BEFORE_TITLE))) {
    const kind = m[1].toLowerCase()
    if ((m = message.match(OLD_DAY_BEFORE_MESSAGE))) return dayBeforeAlert({ title: m[1], kind })
  }
  if ((m = title.match(OLD_ANSWER_TITLE))) {
    const name = m[1]
    const word = m[2].toLowerCase()
    const status = word === "accepted" ? "accepted" : word === "declined" ? "declined" : "maybe"
    const quotedTitle = message.match(LAST_QUOTED)
    if (quotedTitle) return answerAlert({ name, status, title: quotedTitle[1] })
  }
  if (OLD_INVITE_TITLE.test(title) && (m = message.match(OLD_INVITE_MESSAGE))) {
    return inviteAlert({ sender: m[1], title: m[2] })
  }
  if (OLD_LIKE_TITLE.test(title) && (m = message.match(OLD_LIKE_MESSAGE))) {
    return likeAlert({ name: m[1], title: m[2] })
  }

  return { title: displayAlertText(rawTitle, "title"), message: displayAlertText(rawMessage) }
}

/** "just now", "5m ago", "3h ago", "2d ago", then the date. */
export function alertTimeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return ""
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return then.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).toLowerCase()
}
