/**
 * The signed-in home: what it shows and the words on it.
 *
 * Everything here is pure, so the sorting and the copy can be checked on
 * their own. The page asks the database once (home_plans) and this file
 * decides what is next up, what still needs an answer and what is past.
 */
import { cardDates, placeWord } from "@/lib/discover"
import { placeForCards } from "@/lib/stop-address"
import { draftFromRow } from "@/lib/draft-store"
import { generalizeLocation } from "@/lib/location-utils"
import { hasTripDate, localToday, tripStatus } from "@/lib/trip-dates"
import { firstName, type TripAnswer } from "@/lib/trip-page"
import { isTripKind } from "@/lib/trip-type"

export type HomeKind = "trip" | "event"

export interface HomePlan {
  id: string
  slug: string | null
  title: string
  kind: HomeKind
  startDate: string | null
  endDate: string | null
  dateTbd: boolean
  /** Already generalised when the organiser hides the exact address. */
  location: string | null
  /** Anyone with the link can open it. */
  isPublic: boolean
  isOwner: boolean
  /** First name of whoever made it. */
  hostName: string
  /** First name of the person an owned copy was stolen from, or "". */
  stolenFromName: string
  /** The viewer's own answer. Null for their own trips and for an invitation not answered yet. */
  myAnswer: TripAnswer | null
  /** Story 118: they can edit its stops, whether or not they said they're in. */
  cohost: boolean
  /** Up to three first names of other people who said they are in. */
  goingNames: string[]
  /** How many other people said they are in. */
  goingCount: number
  createdAt: string
}

const ANSWERS: TripAnswer[] = ["going", "maybe", "no"]

/** A row from the home_plans() database function. */
export function toHomePlan(row: any): HomePlan {
  const location = typeof row.location === "string" && row.location.trim() ? row.location.trim() : null
  const names: string[] = Array.isArray(row.going_names) ? row.going_names : []
  return {
    id: row.id,
    slug: row.slug ?? null,
    title: (row.title || "").trim() || "untitled",
    kind: isTripKind(row.kind, row.start_date, row.end_date) ? "trip" : "event",
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    dateTbd: !!row.date_tbd,
    // Story 63: someone else's card never carries a street address; your own plans show what you typed.
    location: row.is_owner ? location : placeForCards(location && row.share_precise_location === false ? generalizeLocation(location) : location),
    isPublic: !!row.is_public,
    isOwner: !!row.is_owner,
    hostName: firstName(row.host_name),
    stolenFromName: firstName(row.stolen_from_name),
    myAnswer: ANSWERS.includes(row.my_answer) ? row.my_answer : null,
    cohost: row.cohost === true && !row.is_owner,
    goingNames: names.map((n) => firstName(n)).filter(Boolean).slice(0, 3),
    goingCount: Math.max(0, Number(row.going_count) || 0),
    createdAt: row.created_at ?? "",
  }
}

/** An invitation the viewer has not answered. Being made a co-host is not one. */
export function needsAnswer(plan: HomePlan): boolean {
  return !plan.isOwner && !plan.cohost && plan.myAnswer === null
}

export interface HomeSections {
  /** The soonest thing with a date today or later, or null. Never something with no date. */
  nextUp: HomePlan | null
  /** The rest of what they co-host and isn't over: dated first, soonest first. */
  cohosting: HomePlan[]
  /** The rest of what has a date and still needs an answer. Always listed in full. */
  unanswered: HomePlan[]
  /** The rest of what has a date: their own, and invitations already answered. */
  answered: HomePlan[]
  /** Everything with no date yet, shown below the dated ones. Needs-an-answer first, then newest. */
  undated: HomePlan[]
  /** Already happened, most recent first. */
  past: HomePlan[]
}

const dayValue = (value: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "")
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

/** A real date is set (and not marked "to be decided"). */
export function isDated(plan: Pick<HomePlan, "startDate" | "dateTbd">): boolean {
  return hasTripDate(plan.startDate, plan.dateTbd) && dayValue(plan.startDate) !== null
}

/**
 * Sorts everything into the home's sections. "next up" is the soonest thing
 * with a date that has not finished; something with no date never takes that
 * place, however new it is. An invitation the viewer said "can't" to is left out,
 * unless they are its co-host: those stay, under "co-hosting".
 */
export function homeSections(plans: HomePlan[], today: string = localToday()): HomeSections {
  const kept = plans.filter((plan) => plan.myAnswer !== "no" || plan.cohost)
  const dated: HomePlan[] = []
  const undated: HomePlan[] = []
  const past: HomePlan[] = []
  for (const plan of kept) {
    if (!isDated(plan)) undated.push(plan)
    else if (tripStatus(plan.startDate, plan.endDate, today, plan.dateTbd) === "past") past.push(plan)
    else dated.push(plan)
  }

  dated.sort((a, b) => dayValue(a.startDate)! - dayValue(b.startDate)! || a.title.localeCompare(b.title))
  undated.sort((a, b) => Number(needsAnswer(b)) - Number(needsAnswer(a)) || b.createdAt.localeCompare(a.createdAt))
  past.sort((a, b) => (dayValue(b.endDate ?? b.startDate) ?? 0) - (dayValue(a.endDate ?? a.startDate) ?? 0))

  // What's next is something they might go to, so not a plan they said "can't" to.
  const nextUp = dated.find((plan) => plan.myAnswer !== "no") ?? null
  const rest = dated.filter((plan) => plan !== nextUp)
  return {
    nextUp,
    cohosting: [...rest, ...undated].filter((plan) => plan.cohost),
    unanswered: rest.filter(needsAnswer),
    answered: rest.filter((plan) => !plan.cohost && !needsAnswer(plan)),
    undated: undated.filter((plan) => !plan.cohost),
    past,
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** "in 3 days", "tomorrow", "today", "happening now", "in 5 weeks", "in 3 months", "no date yet". */
export function countdown(plan: Pick<HomePlan, "startDate" | "endDate" | "dateTbd">, today: string = localToday()): string {
  const start = hasTripDate(plan.startDate, plan.dateTbd) ? dayValue(plan.startDate) : null
  const now = dayValue(today)
  if (start === null || now === null) return "no date yet"
  const days = Math.round((start - now) / 86_400_000)
  if (days < 0) {
    const end = dayValue(plan.endDate) ?? start
    return end >= now ? "happening now" : "already happened"
  }
  if (days === 0) return "today"
  if (days === 1) return "tomorrow"
  if (days < 28) return `in ${days} days`
  if (days < 84) return `in ${Math.round(days / 7)} weeks`
  if (days < 365) return `in ${plural(Math.max(3, Math.round(days / 30.4)), "month")}`
  const years = Math.floor(days / 365)
  return years === 1 ? "in over a year" : `in over ${years} years`
}

/** "sat, dec 12 · san antonio" */
export function planMeta(plan: HomePlan, now: Date = new Date()): string {
  return [cardDates(plan, now), placeWord(plan.location)].filter(Boolean).join(" · ")
}

/** "co-hosting with dre", "invited by dre" on an invitation, "stolen from maya" on a copy, or "". */
export function planTag(plan: HomePlan): string {
  if (plan.cohost) return plan.hostName ? `co-hosting with ${plan.hostName}` : "co-hosting"
  if (!plan.isOwner) return plan.hostName ? `invited by ${plan.hostName}` : "invited"
  return plan.stolenFromName ? `stolen from ${plan.stolenFromName}` : ""
}

export interface WhosIn {
  /** One letter per face, three at most. */
  faces: string[]
  /** "maya, jo, priya +3 in", "you, dre +1 in" or "no one’s in yet". */
  text: string
}

/** Who said they are in, with the viewer first once they have said so. */
export function whosIn(plan: HomePlan, myAnswer: TripAnswer | null = plan.myAnswer): WhosIn {
  const me = !plan.isOwner && myAnswer === "going"
  const names = [...(me ? ["you"] : []), ...plan.goingNames].slice(0, 3)
  const total = plan.goingCount + (me ? 1 : 0)
  if (total === 0 || names.length === 0) return { faces: [], text: "no one’s in yet" }
  const more = total - names.length
  return {
    faces: names.map((name) => name.charAt(0)),
    text: `${names.join(", ")}${more > 0 ? ` +${more}` : ""} in`,
  }
}

/** The small count beside "also coming up". */
export function restCountText(unanswered: number, answered: number): string {
  if (unanswered > 0) return `${unanswered} ${unanswered === 1 ? "needs" : "need"} an answer`
  return answered > 0 ? `${answered} more` : ""
}

/** "hey riley, welcome in" */
export function welcomeLine(name: string | null | undefined): string {
  const first = firstName(name)
  return first ? `hey ${first}, welcome in` : "hey, welcome in"
}

export const HOME_COPY = {
  emptyTitle: "nothing planned yet. let’s fix that.",
  emptyBody: "put a trip or a night out here, send one link, and see who’s in. it saves as a draft the second you start.",
  undatedTitle: "nothing has a date yet.",
  undatedBody: "pick a date on a trip or event and it shows up here as next up.",
  middleTitle: "nothing in the middle yet",
  middleBody: "your drafts, your upcoming trips and events, and anything a friend invites you to will show up right here.",
  noDraftsTitle: "no drafts",
  noDraftsBody: "anything you start saves here on its own, so you can leave and come back.",
  loadingMine: "loading your drafts, trips and events…",
  loadingFeed: "finding something to steal…",
  deleteFailed: "that didn’t delete. check your connection and try again.",
  loadFailed: "we couldn’t load your trips and events.",
} as const

/* ------------------------------- drafts -------------------------------- */

export interface HomeDraft {
  id: string
  kind: HomeKind
  title: string
  /** "edited 2 hours ago" */
  edited: string
  /** "4 stops so far" */
  stops: string
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

/** "edited just now", "edited 2 hours ago", "edited yesterday", "edited 3 days ago", "edited dec 2". */
export function editedText(updatedAt: string | null | undefined, now: Date = new Date()): string {
  const then = updatedAt ? new Date(updatedAt) : null
  if (!then || Number.isNaN(then.getTime())) return "edited a while ago"
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (minutes < 1) return "edited just now"
  if (minutes < 60) return `edited ${plural(minutes, "minute")} ago`
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000)
  if (days <= 0 || minutes < 12 * 60) return `edited ${plural(Math.floor(minutes / 60), "hour")} ago`
  if (days === 1) return "edited yesterday"
  if (days < 7) return `edited ${days} days ago`
  const year = then.getFullYear() === now.getFullYear() ? "" : `, ${then.getFullYear()}`
  return `edited ${MONTHS[then.getMonth()]} ${then.getDate()}${year}`
}

/** "4 stops so far", "1 stop so far", "no stops yet". */
export function stopsSoFar(count: number): string {
  return count > 0 ? `${plural(count, "stop")} so far` : "no stops yet"
}

/** A row of the drafts table, whichever screen saved it, as the home shows it. */
export function toHomeDraft(row: any, now: Date = new Date()): HomeDraft {
  const draft = draftFromRow(row)
  const stops = draft.days.reduce((n, day) => n + day.stops.filter((stop) => stop.name.trim()).length, 0)
  return {
    id: row.id,
    kind: draft.kind === "trip" ? "trip" : "event",
    title: draft.title.trim() || "untitled",
    edited: editedText(row.updated_at ?? row.created_at, now),
    stops: stopsSoFar(stops),
  }
}

/* -------------------------------- feed --------------------------------- */

export type HomeFeedTab = "following" | "discover"

export const FEED_STEP = 3

export function feedSub(tab: HomeFeedTab): string {
  return tab === "following" ? "new from the people you follow" : "from people you don’t follow yet"
}

/** The discover tab leaves out the viewer's own and anything by someone they follow. */
export function notFollowedYet<T extends { author: { id: string | null } }>(cards: T[], viewerId: string, followed: string[]): T[] {
  const skip = new Set([viewerId, ...followed])
  return cards.filter((card) => !card.author.id || !skip.has(card.author.id))
}
