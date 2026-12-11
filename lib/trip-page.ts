/**
 * The words and decisions on the trip page, kept apart from the markup so
 * they can be checked on their own.
 */

export type TripAnswer = "going" | "maybe" | "no"

/** Who is looking at the page. It decides the pinned bar. */
export type VisitorKind = "owner" | "invited" | "visitor"

/**
 * The owner sees their own bar. Someone who was sent the link is asked
 * "are you in?". Someone browsing (a public trip opened from discover or a
 * profile) is not asked; they can steal it or copy the link.
 */
export function visitorKind(input: {
  isOwner: boolean
  isPublic: boolean
  /** The address carries ?invite or ?rsvp. */
  hasInviteParam: boolean
  /** They already hold an invitation or an answer for this trip. */
  isInvitee: boolean
  /** They got here by browsing the site, not by opening the link itself. */
  arrivedInApp: boolean
}): VisitorKind {
  if (input.isOwner) return "owner"
  if (!input.isPublic || input.hasInviteParam || input.isInvitee) return "invited"
  return input.arrivedInApp ? "visitor" : "invited"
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

function parseDay(value?: string | null): Date | null {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** "fri mar 12" */
export function dayLabel(value?: string | null | Date): string {
  const date = value instanceof Date ? value : parseDay(value)
  if (!date) return ""
  const weekday = date.toLocaleDateString("en-US", { weekday: "short" })
  const month = date.toLocaleDateString("en-US", { month: "short" })
  return `${weekday} ${month} ${date.getDate()}`.toLowerCase()
}

/**
 * The header's date line: "fri mar 12 – sun mar 14", or one day on its own.
 * The year is added only when it is not this year. "" when there is no date.
 */
export function tripPageDates(start?: string | null, end?: string | null, now: Date = new Date()): string {
  const s = parseDay(start)
  if (!s) return ""
  const e = parseDay(end)
  const range = e && e.getTime() > s.getTime() ? `${dayLabel(s)} – ${dayLabel(e)}` : dayLabel(s)
  const year = (e && e.getTime() > s.getTime() ? e : s).getFullYear()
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

/**
 * Whether the visitor got to this trip by browsing the site rather than by
 * opening its link.
 *
 * The page they first loaded tells them apart: a link opened from a chat
 * loads the trip itself; a trip opened from discover or a profile was
 * reached from another page of the site.
 */
export function arrivedInApp(input: {
  /** Path of the document that was first loaded in this tab's current page. */
  loadedPath: string | null
  /** Path being shown now. */
  currentPath: string
  tripId: string
  /** Path of a same-site page that linked here with a full page load, if any. */
  sameSiteReferrerPath: string | null
}): boolean {
  const isThisTrip = (path: string) =>
    path === input.currentPath || path.toLowerCase().includes(input.tripId.toLowerCase())
  // Coming back from signing in, or from making a copy, is not browsing.
  const browsing = (path: string | null) =>
    !!path && !isThisTrip(path) && !path.startsWith("/auth") && !path.startsWith("/steal")

  return browsing(input.loadedPath) || browsing(input.sameSiteReferrerPath)
}
