/**
 * The start-something flow: trip or event → starter → editable plan.
 * Pure helpers live here so the screens stay thin and the rules are testable.
 */

import { looksLikeStreetAddress } from "@/lib/stop-address"
import { clockText, parseClockTime } from "@/lib/stop-times"

/** What the person is starting. "plan" is the internal name for an event and is stored as the existing `event` type. */
export type StartKind = "trip" | "plan"

export interface Starter {
  slug: string
  name: string
  description: string
  /** Every stop, in order, across all days. */
  stops: string[]
  /** The stops day by day. A trip starter can have several days; an event starter has one. Missing means one day of `stops`. */
  days?: string[][]
  /** What this starter is for. Step 2 only offers starters of the chosen type. */
  kind: StartKind
}

export interface PlanStop {
  id: string
  name: string
  /** "19:30", or "" when no time has been given. */
  time: string
  address: string
  note: string
  /** Anything an older draft kept on the stop that this screen does not edit. Carried, never shown. */
  extra?: Record<string, unknown>
}

export interface PlanDay {
  id: string
  stops: PlanStop[]
}

/** Who can find it: only people handed the link, or anyone browsing discover. */
/**
 * The two settings a trip or event can have.
 * private: opens for anyone with the link, and is listed nowhere.
 * public: anyone can find it on discover and on its maker's profile.
 */
export type Visibility = "private" | "public"

/** Reads a stored value, including the older "link" / "discover" names. Anything unknown is private. */
export function toVisibility(value: unknown): Visibility {
  return value === "public" || value === "discover" ? "public" : "private"
}

/** The choice as the create flow words it: one line each (story 92). */
export const VISIBILITY_COPY: Record<Visibility, { title: string }> = {
  public: { title: "anyone with the link or on discover" },
  private: { title: "only people i add" },
}

/** Asked once when something private is about to become public. Going back to private asks nothing. */
export const MAKE_PUBLIC_QUESTION = "make it public?"
export const MAKE_PUBLIC_WARNING = "strangers will be able to see it and steal it."
export const MAKE_PUBLIC_YES = "make it public"
export const MAKE_PUBLIC_NO = "keep it private"

/** True when a change of setting has to be confirmed first: only private to public. */
export function needsPublicConfirm(from: Visibility, to: Visibility): boolean {
  return to === "public" && from !== "public"
}

export interface PlanDraft {
  kind: StartKind
  title: string
  /** yyyy-mm-dd, or "" when no date has been chosen. For a trip this is the first day. */
  date: string
  /**
   * The end date as the person typed or picked it, or "" (or absent) when
   * they gave none and the trip simply ends on its last day. Kept exactly as
   * given, even when it is before the start, so neither field is ever cleared
   * to make the other fit.
   */
  end?: string
  place: string
  /** A trip has one entry per day. An event always has exactly one. */
  days: PlanDay[]
  visibility: Visibility
  /**
   * Story 92: who set `visibility`. "you" once the owner tapped an option,
   * and it is then left alone. "rule" when something private in the plan
   * (privateReason) made it start private. Absent: the plain default.
   */
  visibilityBy?: "you" | "rule"
  /** The cover photo as a data URL until the trip is sent, or "" for none. Trips only. */
  cover: string
  /** The starter this draft was built from, so reloading does not rebuild it. */
  starter: string | null
  /**
   * Story 63: on a public plan, "show exact addresses to everyone". Off (absent
   * or false) by default: people outside the plan see each stop's area only.
   */
  showAddresses?: boolean
  /**
   * Story 90: on a public plan, "show notes to everyone". Off (absent or
   * false) by default: people who find the plan on discover don't see notes.
   */
  showNotes?: boolean
}

export const DRAFT_STORAGE_KEY = "tinerary.start.draft"

export function parseKind(value: string | null | undefined): StartKind {
  return value === "trip" ? "trip" : "plan"
}

/** The type in the URL, or null when it names none: the screen then has to ask. */
export function chosenKind(value: string | null | undefined): StartKind | null {
  return value === "trip" || value === "plan" ? value : null
}

export function storedKind(kind: StartKind): "trip" | "event" {
  return kind === "trip" ? "trip" : "event"
}

let counter = 0
export function newStopId(): string {
  counter += 1
  return `s${Date.now().toString(36)}${counter}`
}

export function newStop(name = ""): PlanStop {
  return { id: newStopId(), name, time: "", address: "", note: "" }
}

export function newDay(stops: PlanStop[] = []): PlanDay {
  return { id: `d${newStopId()}`, stops }
}

/**
 * Story 62: who can see a new trip or event before the owner picks. Public,
 * so discover fills up, unless their account is private.
 */
export function startingVisibility(privateAccount: boolean): Visibility {
  return privateAccount ? "private" : "public"
}

export function draftFromStarter(chosen: StartKind, starter: Starter | null, visibility: Visibility = startingVisibility(false)): PlanDraft {
  // A starter knows what it is; from scratch, the type is the one chosen.
  const kind = starter ? starter.kind : chosen
  return startingRule({
    kind,
    title: starter ? starter.name : kind === "trip" ? "untitled trip" : "untitled event",
    date: "",
    place: "",
    days: starter
      ? (starter.days ?? [starter.stops]).map((day) => newDay(day.map((name) => newStop(name))))
      : [newDay([])],
    visibility,
    cover: "",
    starter: starter ? starter.slug : null,
  })
}

/**
 * Story 92: starters for family and close friends. Their plans start private.
 * Only "bach-weekend" is a row in plan_starters today; the others start
 * private the day they are added.
 */
const PRIVATE_STARTERS: Record<string, string> = {
  "bach-weekend": "this is a bach weekend",
  reunion: "this is a reunion",
  "family-reunion": "this is a family reunion",
  "birthday-at-home": "this is a birthday at home",
}

/**
 * A stop's address box that holds more than a venue or a city. Any number in
 * it counts, so addresses that don't read like US ones do too ("calle 60
 * #491"). Wrong now and then for a venue ("pier 39"), on the private side.
 */
const isExactAddress = (address: string) => looksLikeStreetAddress(address) || /\d/.test(address)

export type PrivateReason = "starter" | "address" | "note" | "photo"

/** Why a plan starts private, or null when nothing in it is private. */
export function privateReason(draft: Pick<PlanDraft, "days" | "place" | "cover" | "starter">): PrivateReason | null {
  const stops = allStops(draft)
  if (looksLikeStreetAddress(draft.place) || stops.some((s) => isExactAddress(s.address) || looksLikeStreetAddress(s.name))) return "address"
  if (stops.some((s) => s.note.trim())) return "note"
  if (draft.cover) return "photo"
  return draft.starter && draft.starter in PRIVATE_STARTERS ? "starter" : null
}

/**
 * Story 92: public stays preselected, except while the plan holds something
 * private. A choice the owner made, and a private account's default, stand.
 */
export function startingRule(draft: PlanDraft): PlanDraft {
  if (draft.visibilityBy === "you") return draft
  const reason = privateReason(draft)
  if (reason && draft.visibility === "public") return { ...draft, visibility: "private", visibilityBy: "rule" }
  if (!reason && draft.visibilityBy === "rule") return { ...draft, visibility: "public", visibilityBy: undefined }
  return draft
}

/** The owner tapped one of the two options. */
export function pickVisibility(draft: PlanDraft, visibility: Visibility): PlanDraft {
  return { ...draft, visibility, visibilityBy: "you" }
}

/** "this has an address in it, so it starts private." Empty when the rule didn't decide. */
export function privateReasonLine(draft: PlanDraft): string {
  if (draft.visibilityBy !== "rule") return ""
  const reason = privateReason(draft)
  if (!reason) return ""
  const why =
    reason === "starter" ? PRIVATE_STARTERS[draft.starter ?? ""] : `this has ${reason === "address" ? "an address" : `a ${reason}`} in it`
  return `${why}, so it starts private.`
}

/** Swap a stop with its neighbour. Out-of-range moves return the list unchanged. */
export function moveStop(stops: PlanStop[], index: number, by: -1 | 1): PlanStop[] {
  const target = index + by
  if (index < 0 || index >= stops.length || target < 0 || target >= stops.length) return stops
  const next = stops.slice()
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

export function stopCountText(count: number): string {
  return plural(count, "stop")
}

export function dayCountText(count: number): string {
  return plural(count, "day")
}

/** Every stop of the draft, in order. */
export function allStops(draft: Pick<PlanDraft, "days">): PlanStop[] {
  return draft.days.flatMap((d) => d.stops)
}

/** Beside "the trip": "3 days · 7 stops". An event has no days to count. */
export function countLine(draft: Pick<PlanDraft, "kind" | "days">): string {
  const stops = stopCountText(allStops(draft).length)
  return draft.kind === "trip" ? `${dayCountText(draft.days.length)} · ${stops}` : stops
}

/** The desktop panel's summary: "3 days · 7 stops · private". */
export function readySummary(draft: Pick<PlanDraft, "kind" | "days" | "visibility">): string {
  return `${countLine(draft)} · ${draft.visibility}`
}

/** Stops that will actually be saved: named ones, trimmed. */
export function namedStops(stops: PlanStop[]): string[] {
  return stops.map((s) => s.name.trim()).filter(Boolean)
}

/** A plan can be sent once it has a title and at least one named stop. */
export function canSend(draft: Pick<PlanDraft, "title" | "days">): boolean {
  return namedStops(allStops(draft)).length > 0 && draft.title.trim().length > 0
}

/** Why send is off, or "" when it can be sent. */
export function blockedText(draft: Pick<PlanDraft, "title" | "days">): string {
  if (allStops(draft).length === 0) return "add at least one stop to send it."
  if (!canSend(draft)) return "give it a title and name at least one stop to send it."
  return ""
}

// ── Editing days and stops ──────────────────────────────────────────────────

const mapDays = (days: PlanDay[], dayId: string, change: (stops: PlanStop[]) => PlanStop[]): PlanDay[] =>
  days.map((d) => (d.id === dayId ? { ...d, stops: change(d.stops) } : d))

/** Change one stop, wherever it is. */
export function editStop(days: PlanDay[], stopId: string, patch: Partial<Omit<PlanStop, "id">>): PlanDay[] {
  return days.map((d) =>
    d.stops.some((s) => s.id === stopId) ? { ...d, stops: d.stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s)) } : d,
  )
}

/** Add an empty stop to a day: after `afterStopId` when given, otherwise at the end. Returns the new stop's id too. */
export function addStop(days: PlanDay[], dayId: string, afterStopId?: string): { days: PlanDay[]; stopId: string } {
  const stop = newStop()
  return {
    stopId: stop.id,
    days: mapDays(days, dayId, (stops) => {
      const at = afterStopId ? stops.findIndex((s) => s.id === afterStopId) : -1
      return at < 0 ? [...stops, stop] : [...stops.slice(0, at + 1), stop, ...stops.slice(at + 1)]
    }),
  }
}

/**
 * Enter in a stop's name: the stop is kept and the next one opens. An unnamed
 * stop is not added to; an empty stop already waiting below is reused.
 */
export function stopAfterEnter(days: PlanDay[], stopId: string): { days: PlanDay[]; focusId: string | null } {
  const day = days.find((d) => d.stops.some((s) => s.id === stopId))
  if (!day) return { days, focusId: null }
  const index = day.stops.findIndex((s) => s.id === stopId)
  if (!day.stops[index].name.trim()) return { days, focusId: null }
  const next = day.stops[index + 1]
  if (next && !next.name.trim()) return { days, focusId: next.id }
  const added = addStop(days, day.id, stopId)
  return { days: added.days, focusId: added.stopId }
}

export function deleteStop(days: PlanDay[], stopId: string): PlanDay[] {
  return days.map((d) => (d.stops.some((s) => s.id === stopId) ? { ...d, stops: d.stops.filter((s) => s.id !== stopId) } : d))
}

/** Move a stop up or down inside its own day. */
export function shiftStop(days: PlanDay[], stopId: string, by: -1 | 1): PlanDay[] {
  return days.map((d) => {
    const index = d.stops.findIndex((s) => s.id === stopId)
    return index < 0 ? d : { ...d, stops: moveStop(d.stops, index, by) }
  })
}

/** Move a stop to the end of another day. */
export function moveStopToDay(days: PlanDay[], stopId: string, dayId: string): PlanDay[] {
  const from = days.find((d) => d.stops.some((s) => s.id === stopId))
  if (!from || from.id === dayId || !days.some((d) => d.id === dayId)) return days
  const stop = from.stops.find((s) => s.id === stopId)!
  return days.map((d) =>
    d.id === from.id ? { ...d, stops: d.stops.filter((s) => s.id !== stopId) } : d.id === dayId ? { ...d, stops: [...d.stops, stop] } : d,
  )
}

/** "dinner moved to day 2." */
export function movedText(stop: Pick<PlanStop, "name">, dayNumber: number): string {
  return `${stop.name.trim() || "that stop"} moved to day ${dayNumber}.`
}

export const MAX_DAYS = 30

export function addDay(days: PlanDay[]): PlanDay[] {
  return days.length >= MAX_DAYS ? days : [...days, newDay()]
}

/** Only an empty day can be dropped, and never the last one left. */
export function canRemoveDay(days: PlanDay[], dayId: string): boolean {
  const day = days.find((d) => d.id === dayId)
  return !!day && day.stops.length === 0 && days.length > 1
}

export function removeDay(days: PlanDay[], dayId: string): PlanDay[] {
  return canRemoveDay(days, dayId) ? days.filter((d) => d.id !== dayId) : days
}

// ── Dates ───────────────────────────────────────────────────────────────────

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function toDate(iso: string): Date | null {
  const m = ISO_DAY.exec(iso)
  if (!m) return null
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

/** The day `by` days after an ISO day, or "" when it is not a date. */
export function addDaysIso(iso: string, by: number): string {
  const date = toDate(iso)
  if (!date) return ""
  date.setDate(date.getDate() + by)
  return todayIso(date)
}

/** The date of day `index` (0 for the first), or "" when the trip has no start date. */
export function dayDateIso(draft: Pick<PlanDraft, "date">, index: number): string {
  return addDaysIso(draft.date, index)
}

/**
 * The end date that is saved: a trip ends on its last day, so what is stored
 * always agrees with the days on the screen.
 */
export function endDateIso(draft: Pick<PlanDraft, "date" | "days">): string {
  return addDaysIso(draft.date, draft.days.length - 1)
}

/** "fri, mar 5" */
export function dayDateText(iso: string): string {
  const date = toDate(iso)
  if (!date) return ""
  const weekday = date.toLocaleDateString("en-US", { weekday: "short" })
  const month = date.toLocaleDateString("en-US", { month: "short" })
  return `${weekday}, ${month} ${date.getDate()}`.toLowerCase()
}

/** What the end date field shows: the end as typed, otherwise the trip's last day. */
export function endFieldValue(draft: Pick<PlanDraft, "date" | "days" | "end">): string {
  return draft.end || endDateIso(draft)
}

/** Days from `start` to `end`, counting both, or null when either is not a date. */
function spanDays(start: string, end: string): number | null {
  const a = toDate(start)
  const b = toDate(end)
  return a && b ? Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1 : null
}

/**
 * The days a trip has once its dates say how long it is. Empty days are added
 * at the end or dropped from it; a day that has stops is never dropped. When
 * the two dates do not make a trip (one missing, backwards, too long) the days
 * stay as they are.
 */
function fitDays(days: PlanDay[], start: string, end: string): PlanDay[] {
  const wanted = spanDays(start, end)
  if (wanted === null || wanted < 1 || wanted > MAX_DAYS || wanted === days.length) return days
  let next = days.slice()
  while (next.length < wanted) next.push(newDay())
  while (next.length > wanted && next[next.length - 1].stops.length === 0) next = next.slice(0, -1)
  return next
}

export type DateChange = Pick<PlanDraft, "date" | "end" | "days">

/**
 * Typing or picking the start date. Only the start changes. An end date the
 * person gave stays exactly where it is, and the days follow when the two
 * agree; with no end given, the trip keeps its length and moves as a whole.
 */
export function changeStartDate(draft: Pick<PlanDraft, "date" | "days" | "end">, start: string): DateChange {
  // Clearing the start must not blank the end the field was showing.
  const end = draft.end || (!start && draft.date && draft.days.length > 1 ? endDateIso(draft) : "")
  return { date: start, end, days: end ? fitDays(draft.days, start, end) : draft.days }
}

/**
 * Typing or picking the end date. Only the end changes; the start is never
 * touched. Clearing it goes back to ending on the last day.
 */
export function changeEndDate(draft: Pick<PlanDraft, "date" | "days" | "end">, end: string): DateChange {
  return { date: draft.date, end, days: end ? fitDays(draft.days, draft.date, end) : draft.days }
}

/** What is wrong with the two dates as they stand, or "". Both dates stay on the screen either way. */
export function dateProblem(draft: Pick<PlanDraft, "date" | "days" | "end">): string {
  if (!draft.end) return ""
  if (!draft.date) return "add a start date to go with the end date."
  const wanted = spanDays(draft.date, draft.end)
  if (wanted === null) return ""
  if (wanted < 1) return "the end date can’t be before the start date."
  if (wanted > MAX_DAYS) return `a trip can have up to ${MAX_DAYS} days.`
  if (draft.days.length > wanted) return `day ${draft.days.length} still has stops. move or delete them to end the trip sooner.`
  return ""
}

/**
 * A complete date from a date field, or "" while one is still being typed.
 * A browser reports each digit of the year as it arrives ("0002", "0020",
 * "0202"): those are someone mid-way through "2027", not a date to act on.
 */
export function typedDate(value: string): string {
  const m = ISO_DAY.exec(value)
  return m && Number(m[1]) >= 1000 && toDate(value) ? value : ""
}

export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

const isStop = (s: any) => s && typeof s.id === "string" && typeof s.name === "string"

export function isValidDraft(value: unknown): boolean {
  if (!value || typeof value !== "object") return false
  const d = value as Record<string, unknown>
  const base =
    (d.kind === "trip" || d.kind === "plan") &&
    typeof d.title === "string" &&
    typeof d.date === "string" &&
    typeof d.place === "string"
  if (!base) return false
  // Drafts saved before trips had days hold one flat list of stops.
  if (Array.isArray(d.days)) {
    return d.days.length > 0 && d.days.every((day: any) => day && typeof day.id === "string" && Array.isArray(day.stops) && day.stops.every(isStop))
  }
  return Array.isArray(d.stops) && d.stops.every(isStop)
}

const fillStop = (s: any): PlanStop => ({
  id: s.id,
  name: s.name,
  time: typeof s.time === "string" ? s.time : "",
  address: typeof s.address === "string" ? s.address : "",
  note: typeof s.note === "string" ? s.note : "",
  ...(s.extra && typeof s.extra === "object" ? { extra: s.extra } : {}),
})

/** A stored draft in today's shape, or null when it is not a draft. Older drafts are brought forward, not dropped. */
export function normalizeDraft(value: unknown): PlanDraft | null {
  if (!isValidDraft(value)) return null
  const d = value as any
  let days: PlanDay[] = Array.isArray(d.days)
    ? d.days.map((day: any) => ({ id: day.id, stops: day.stops.map(fillStop) }))
    : [newDay(d.stops.map(fillStop))]
  // An event is one list: fold any extra days into it.
  if (d.kind === "plan" && days.length > 1) days = [{ id: days[0].id, stops: days.flatMap((day) => day.stops) }]
  return {
    kind: d.kind,
    title: d.title,
    date: d.date,
    ...(d.kind === "trip" && typeof d.end === "string" && d.end ? { end: d.end } : {}),
    place: d.place,
    days,
    visibility: toVisibility(d.visibility),
    ...(d.visibilityBy === "you" || d.visibilityBy === "rule" ? { visibilityBy: d.visibilityBy } : {}),
    cover: d.kind === "trip" && typeof d.cover === "string" ? d.cover : "",
    starter: typeof d.starter === "string" ? d.starter : null,
    ...(typeof d.showAddresses === "boolean" ? { showAddresses: d.showAddresses } : {}),
    ...(typeof d.showNotes === "boolean" ? { showNotes: d.showNotes } : {}),
  }
}

export function loadDraft(): PlanDraft | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    return raw ? normalizeDraft(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveDraft(draft: PlanDraft): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Storage can be unavailable or full (a large photo): try without the photo, else the draft lives in memory only.
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...draft, cover: "" }))
    } catch {
      // nothing more to do
    }
  }
}

// ── Sending ─────────────────────────────────────────────────────────────────

export interface SentStop {
  title: string
  time?: string
  location?: string
  description?: string
  /** "Day 2" on a trip, so a stop without a time still belongs to its day. */
  day?: string
  /** The calendar day the stop is on, when the trip has dates. */
  date?: string
  /** Carried from a draft made in the old form. */
  requireRsvp?: boolean
}

/** The stops as they are stored: named ones only, each on its own day. */
export function stopsToSend(draft: Pick<PlanDraft, "kind" | "date" | "days">): SentStop[] {
  return draft.days.flatMap((day, index) =>
    day.stops
      .filter((s) => s.name.trim())
      .map((s) => {
        const date = dayDateIso(draft, index)
        return {
          title: s.name.trim(),
          ...(s.time && date ? { time: s.time } : {}),
          ...(s.address.trim() ? { location: s.address.trim() } : {}),
          ...(s.note.trim() ? { description: s.note.trim() } : {}),
          ...(draft.kind === "trip" ? { day: `Day ${index + 1}` } : {}),
          ...(date ? { date } : {}),
          ...(s.extra?.requireRsvp === true ? { requireRsvp: true } : {}),
        }
      }),
  )
}

// ── Typing that has not reached the server yet ──────────────────────────────

const UNSAVED_STORAGE_KEY = "tinerary.start.unsaved"

/**
 * A saved draft's newest state, kept in this browser from the moment it is
 * typed until a save confirms it. If the page is closed or reloaded before
 * that, this copy is what opens next, so the last words typed are not lost.
 */
export function saveUnsaved(id: string, draft: PlanDraft): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(UNSAVED_STORAGE_KEY, JSON.stringify({ id, draft }))
  } catch {
    try {
      // Too big with a photo that is still uploading: keep the words.
      window.localStorage.setItem(UNSAVED_STORAGE_KEY, JSON.stringify({ id, draft: { ...draft, cover: "" }, noCover: true }))
    } catch {
      // nothing more to do
    }
  }
}

/** The unsaved copy of draft `id`, or null. `hasCover` is false when the copy could not hold the photo. */
export function loadUnsaved(id: string): { draft: PlanDraft; hasCover: boolean } | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(UNSAVED_STORAGE_KEY)
    const stored = raw ? JSON.parse(raw) : null
    if (!stored || stored.id !== id) return null
    const draft = normalizeDraft(stored.draft)
    return draft ? { draft, hasCover: stored.noCover !== true } : null
  } catch {
    return null
  }
}

/** Forget the unsaved copy: of draft `id`, or whichever it is when no id is given. */
export function clearUnsaved(id?: string): void {
  if (typeof window === "undefined") return
  try {
    if (id) {
      const raw = window.localStorage.getItem(UNSAVED_STORAGE_KEY)
      if (raw && JSON.parse(raw)?.id !== id) return
    }
    window.localStorage.removeItem(UNSAVED_STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}

const ROW_ID_STORAGE_KEY = "tinerary.start.draft.row"

/**
 * The id the draft in this browser will have as a row, chosen before its
 * first save. If the page is reloaded while that save is on its way, the
 * next save goes to the same row instead of leaving a second draft behind.
 */
export function pendingRowId(): string | undefined {
  if (typeof window === "undefined" || typeof crypto === "undefined" || !crypto.randomUUID) return undefined
  try {
    const stored = window.localStorage.getItem(ROW_ID_STORAGE_KEY)
    if (stored) return stored
    const id = crypto.randomUUID()
    window.localStorage.setItem(ROW_ID_STORAGE_KEY, id)
    return id
  } catch {
    return undefined
  }
}

/** A different draft is starting in this browser: it gets a row of its own. */
export function forgetPendingRowId(): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(ROW_ID_STORAGE_KEY)
  } catch {
    // nothing to forget
  }
}

export function clearDraft(): void {
  if (typeof window === "undefined") return
  forgetPendingRowId()
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}

export function pickHref(kind: StartKind): string {
  return `/start/pick?type=${kind}`
}

export function planHref(kind: StartKind, starter?: string | null): string {
  return starter ? `/start/plan?type=${kind}&starter=${encodeURIComponent(starter)}` : `/start/plan?type=${kind}`
}

// ── Getting in and out of the flow ──────────────────────────────────────────

/** The one way in to creating anything. */
export const START_HREF = "/start"

const RETURN_STORAGE_KEY = "tinerary:start-return"

/**
 * A place "close" may send someone back to: a path on this site that is not
 * part of the flow itself, the sign-in pages, or the old create page.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null
  const path = value.split(/[?#]/)[0]
  for (const blocked of ["/start", "/auth", "/create"]) {
    if (path === blocked || path.startsWith(`${blocked}/`)) return null
  }
  return value
}

/** Remember the page someone was on when they chose to start something. */
export function rememberStartReturn(): void {
  if (typeof window === "undefined") return
  try {
    const here = safeReturnPath(window.location.pathname + window.location.search)
    if (here) window.sessionStorage.setItem(RETURN_STORAGE_KEY, here)
  } catch {
    // Storage unavailable: close falls back to the home page.
  }
}

/** Where "close" goes: back to the remembered page, or home. */
export function startReturnPath(): string {
  if (typeof window === "undefined") return "/"
  try {
    return safeReturnPath(window.sessionStorage.getItem(RETURN_STORAGE_KEY)) ?? "/"
  } catch {
    return "/"
  }
}

/** Whether /create should hand over to /start: only an existing draft stays. */
export function createRedirectsToStart(pathname: string, draftId: string | null | undefined): boolean {
  const path = pathname.replace(/\/+$/, "")
  return path === "/create" && !draftId
}

// ── Link ready ──────────────────────────────────────────────────────────────

/** What the "ready to share" card shows. It outlives the draft, which is cleared once sent. */
export interface ShareCard {
  kind: StartKind
  title: string
  /** A trip: "fri, mar 5 to sun, mar 7". An event: "sat, feb 7 · 7:30 pm". Or "no date yet". */
  dateLine: string
  /** "3 days · 7 stops" */
  countLine: string
  visibility: Visibility
  /** The place as typed, for the "email it" draft (story 95). */
  place?: string
}

/** A sent trip or event: its card, and where it lives. */
export interface SentPlan extends ShareCard {
  id: string
  /** The full link, with https://. */
  url: string
}

export type SendFailure = "photo" | "words" | "other"

/** The earliest time typed on an event's stops, as "7:30 pm", or "" when none has a time. */
export function eventTimeText(draft: Pick<PlanDraft, "kind" | "days">): string {
  if (draft.kind === "trip") return ""
  const times = draft.days
    .flatMap((d) => d.stops)
    .filter((s) => s.name.trim())
    .map((s) => parseClockTime(s.time))
    .filter((t): t is { hours: number; minutes: number } => t !== null)
    .sort((a, b) => a.hours * 60 + a.minutes - (b.hours * 60 + b.minutes))
  return times[0] ? clockText(times[0].hours, times[0].minutes) : ""
}

/** The card's date line when nothing is picked. */
export const NO_DATE = "no date yet"

/**
 * When it is: a trip's date range ("fri, mar 5 to sun, mar 7"), an event's
 * day and time ("sat, feb 7 · 7:30 pm").
 */
export function cardDateLine(draft: Pick<PlanDraft, "kind" | "date" | "days">): string {
  const start = dayDateText(draft.date)
  if (!start) return NO_DATE
  if (draft.kind !== "trip") return [start, eventTimeText(draft)].filter(Boolean).join(" · ")
  const end = dayDateText(endDateIso(draft))
  return end && end !== start ? `${start} to ${end}` : start
}

/** Named stops only: the card counts what friends will see. */
export function shareCard(draft: PlanDraft): ShareCard {
  const days = draft.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.name.trim()) }))
  return {
    kind: draft.kind,
    title: draft.title.trim(),
    dateLine: cardDateLine(draft),
    countLine: countLine({ kind: draft.kind, days }),
    visibility: draft.visibility,
    place: draft.place.trim(),
  }
}

/** The link as people read it: no "https://". */
export function linkText(url: string): string {
  return url.replace(/^https?:\/\//, "")
}

/** The same link as a path inside the app. */
export function linkPath(url: string): string {
  return url.replace(/^https?:\/\/[^/]+/, "") || "/"
}

export function kindNoun(kind: StartKind): "trip" | "event" {
  return kind === "trip" ? "trip" : "event"
}

export function visibilityNote(visibility: Visibility): string {
  return visibility === "public" ? "it’s public. anyone can find it on discover and steal it." : "it’s private. only people with the link can see it."
}

/** The one-tap switch beside it on the "ready to share" screen: the other setting. */
export function shareVisibilitySwitch(visibility: Visibility): string {
  return visibility === "public" ? "make it private" : "make it public"
}

/** The two lines of the "that didn’t send" screen: what happened, and what to do. */
export function failureText(failure: SendFailure, kind: StartKind): { body: string; hint: string } {
  const noun = kindNoun(kind)
  if (failure === "photo") {
    return {
      body: `your cover photo didn’t upload. your ${noun} is still here, nothing’s lost.`,
      hint: `still stuck? go back to your ${noun} and remove the photo, then send.`,
    }
  }
  if (failure === "words") {
    return {
      body: `some of the words break our community guidelines. your ${noun} is still here, nothing’s lost.`,
      hint: `go back to your ${noun}, change them, then send.`,
    }
  }
  return {
    body: `we couldn’t make your link. your ${noun} is still here, nothing’s lost.`,
    hint: typeof navigator !== "undefined" && navigator.onLine === false ? "you’re offline. check your connection, then try again." : "that’s on us, not you. try again in a minute.",
  }
}

export const SENT_STORAGE_KEY = "tinerary.start.sent"

export function isSentPlan(value: unknown): value is SentPlan {
  if (!value || typeof value !== "object") return false
  const s = value as Record<string, unknown>
  return (
    (s.kind === "trip" || s.kind === "plan") &&
    ["private", "public", "link", "discover"].includes(s.visibility as string) &&
    ["id", "url", "title", "dateLine", "countLine"].every((key) => typeof s[key] === "string") &&
    /^https?:\/\//.test(s.url as string)
  )
}

/** Remembered for this tab only, so coming back from the group chat still shows the link. */
export function saveSent(sent: SentPlan): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(SENT_STORAGE_KEY, JSON.stringify(sent))
  } catch {
    // the screen still works until the tab reloads
  }
}

export function loadSent(id: string | null | undefined): SentPlan | null {
  if (typeof window === "undefined" || !id) return null
  try {
    const value = JSON.parse(window.sessionStorage.getItem(SENT_STORAGE_KEY) || "null")
    return isSentPlan(value) && value.id === id ? value : null
  } catch {
    return null
  }
}

export function sentHref(kind: StartKind, id: string): string {
  return `/start/plan?type=${kind}&sent=${encodeURIComponent(id)}`
}

// ── Saved drafts and editing ────────────────────────────────────────────────

/** Open a saved draft in step 3. */
export function draftHref(id: string): string {
  return `/start/plan?draft=${encodeURIComponent(id)}`
}

/** Open a trip or event that is already made in step 3. */
export function editHref(id: string): string {
  return `/start/plan?edit=${encodeURIComponent(id)}`
}

/** Where an old /create address goes now. Its id was a draft's or a trip's; step 3 works out which. */
export function createRedirect(draftId: string | null | undefined, stolen?: boolean): string {
  if (!draftId) return START_HREF
  return `/start/plan?id=${encodeURIComponent(draftId)}${stolen ? "&stolen=1" : ""}`
}

export type SaveState = "idle" | "saving" | "saved" | "failed"

/** The words beside the step count while a draft saves itself. */
export function saveStateText(state: SaveState): string {
  if (state === "saving") return "saving…"
  if (state === "saved") return "saved"
  if (state === "failed") return "not saved. we’ll try again."
  return ""
}
