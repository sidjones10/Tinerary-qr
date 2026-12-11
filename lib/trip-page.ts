/**
 * The words and decisions on the trip page, kept apart from the markup so
 * they can be checked on their own.
 */

export type TripAnswer = "going" | "maybe" | "no"

/** Who is looking at the page. It decides the pinned bar. */
export type VisitorKind = "owner" | "invited" | "visitor"

/**
 * The owner sees their own bar. Someone the plan was sent to is asked
 * "are you in?". Anyone else who finds a public plan (discover, explore, a
 * profile, a search engine, a link a stranger passed on) is not asked; they
 * can steal it or save it. Story 83.
 */
export function visitorKind(input: {
  isOwner: boolean
  isPublic: boolean
  /** The address carries ?invite or ?rsvp (an email invitation). */
  hasInviteParam: boolean
  /** Signed in and added by the owner: an invitation or an answer on their account. */
  isInvitee: boolean
  /** They opened the plan's own shared link (?share), now or before on this device. */
  cameByShareLink: boolean
  /** This device already answered; they keep seeing their answer. */
  answeredHere: boolean
  /** False when the owner has turned answers off for this plan. */
  answersOpen: boolean
}): VisitorKind {
  if (input.isOwner) return "owner"
  if (!input.answersOpen) return "visitor"
  // A private plan has no public address: the link itself was the invitation.
  if (!input.isPublic) return "invited"
  if (input.hasInviteParam || input.isInvitee || input.cameByShareLink || input.answeredHere) return "invited"
  return "visitor"
}

/** First word of a display name; never an email address. */
export function firstName(name?: string | null): string {
  const cleaned = (name ?? "").trim().split("@")[0].trim()
  return cleaned.split(/\s+/)[0] || ""
}

/** "maya’s" / "jess’" */
export function possessive(name: string): string {
  if (!name) return "theirs"
  return /s$/i.test(name) ? `${name}’` : `${name}’s`
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

/**
 * A calendar day as a UTC midnight, read back only with UTC getters, so it is
 * the same day on the server and in every browser. "YYYY-MM-DD" is read from
 * its parts; a Date is taken as the calendar day it shows where this runs.
 */
function parseDay(value?: string | null | Date): Date | null {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()))
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
}

/** "fri mar 12" */
export function dayLabel(value?: string | null | Date): string {
  const date = parseDay(value)
  if (!date) return ""
  return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`
}

/**
 * The header's date line: "fri mar 12 – sun mar 14", or one day on its own.
 * The year is added only when it is not this year. "" when there is no date.
 */
export function tripPageDates(start?: string | null, end?: string | null, now: Date = new Date()): string {
  const s = parseDay(start)
  if (!s) return ""
  const e = parseDay(end)
  const range = e && e.getTime() > s.getTime() ? `${dayLabel(s.toISOString())} – ${dayLabel(e.toISOString())}` : dayLabel(s.toISOString())
  const year = (e && e.getTime() > s.getTime() ? e : s).getUTCFullYear()
  return year === now.getFullYear() ? range : `${range}, ${year}`
}

/** Days a trip runs for, counting both ends. Null when it has no dates. */
export function tripDayCount(start?: string | null, end?: string | null): number | null {
  const s = parseDay(start)
  if (!s) return null
  const e = parseDay(end)
  if (!e || e.getTime() <= s.getTime()) return 1
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** "9 stops" */
export function stopCountText(stops: number): string {
  return plural(stops, "stop")
}

/** Beside the type label: "3 days · 9 stops", "3 stops", "3 days · no stops yet". */
export function lengthLine(input: { isTrip: boolean; days: number | null; stops: number }): string {
  const stops = input.stops > 0 ? stopCountText(input.stops) : "no stops yet"
  if (!input.isTrip || !input.days) return stops
  return `${plural(input.days, "day")} · ${stops}`
}

/**
 * One line under the title naming what is in the plan: the first few stops
 * and how many more there are.
 */
export function summaryLine(stopNames: string[], ownerFirstName: string, shown = 4): string {
  const names = stopNames.map((n) => n.trim()).filter(Boolean)
  if (names.length === 0) return `${ownerFirstName || "the organiser"} hasn’t added stops yet.`
  if (names.length <= shown) return names.join(", ")
  return `${names.slice(0, shown).join(", ")} and ${names.length - shown} more`
}

/** Under the first-name box: who will see what is typed there. */
export const NAME_PROMISE = "only people on this plan see your name."
/** In "who's in", for someone who gets the counts and not the names. */
export const NAMES_HIDDEN = "names show once you’re in or a maybe."

export interface WhosInRow {
  /** Empty unless the viewer made the plan or is in or a maybe: everyone else is told how many, never who. */
  first_name: string
  response: TripAnswer
  is_you?: boolean
}

export interface WhosInGroup {
  answer: TripAnswer
  label: string
  count: number
  /** "maya, jo, riley (you)", "no one yet", or NAMES_HIDDEN for a viewer who is not on the plan. */
  names: string
  /** The row the viewer is in. */
  yours: boolean
}

const GROUPS: { answer: TripAnswer; label: string }[] = [
  { answer: "going", label: "in" },
  { answer: "maybe", label: "maybe" },
  { answer: "no", label: "can’t" },
]

/** The three rows of "who's in". The viewer is listed last in their row, marked "(you)". */
export function whosInGroups(rows: WhosInRow[]): WhosInGroup[] {
  return GROUPS.map(({ answer, label }) => {
    const people = rows.filter((r) => r.response === answer)
    const ordered = [...people.filter((r) => !r.is_you), ...people.filter((r) => r.is_you)]
    return {
      answer,
      label,
      count: people.length,
      names: !ordered.length
        ? "no one yet"
        : ordered
            .map((r) => (r.is_you ? `${r.first_name || "you"} (you)` : r.first_name.trim()))
            .filter(Boolean)
            .join(", ") || NAMES_HIDDEN,
      yours: people.some((r) => r.is_you),
    }
  })
}

/**
 * True when the database kept other people's names back from this viewer:
 * a visitor who has not answered, or someone who answered "can't".
 */
export function namesWithheld(rows: WhosInRow[]): boolean {
  return rows.some((r) => !r.is_you && !r.first_name.trim())
}

/** "4 in · 2 maybe · 1 can’t": all that someone without the names is shown. */
export function countsLine(rows: WhosInRow[]): string {
  const n = (answer: TripAnswer) => rows.filter((r) => r.response === answer).length
  return `${n("going")} in · ${n("maybe")} maybe · ${n("no")} can’t`
}

/** What the bar says once you have answered. */
export function answeredText(answer: TripAnswer, name: string): string {
  const who = name.trim() || "you"
  if (answer === "going") return `you’re in, ${who}`
  if (answer === "maybe") return `you’re a maybe, ${who}`
  return `you can’t make it, ${who}`
}

/** ?rsvp=accept|tentative|decline from an email, as an answer. */
export function answerFromParam(value?: string | null): TripAnswer | null {
  if (value === "accept") return "going"
  if (value === "tentative") return "maybe"
  if (value === "decline") return "no"
  return null
}
