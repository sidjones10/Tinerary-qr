import type { SupabaseClient } from "@supabase/supabase-js"
import { isTripKind } from "@/lib/trip-type"
import { addressMap } from "@/lib/stop-address"
import { noteMap } from "@/lib/stop-notes"
import { dayNumber, groupStopsByDay, sortStops, stopStartTime, stopTimeInputValue, tripTimeZone } from "@/lib/stop-times"
import {
  dayDateIso,
  endDateIso,
  newDay,
  normalizeDraft,
  storedKind,
  type PlanDay,
  type PlanDraft,
  type PlanStop,
} from "@/lib/start-flow"

/**
 * Drafts and edits behind step 3.
 *
 * A draft is a row in `drafts`. Step 3 keeps its own shape in `content.plan`
 * and also fills the row's older columns, so every list that reads them still
 * works. A draft made in the old form has no `content.plan`: its columns are
 * mapped across, and whatever step 3 does not edit (description, start time,
 * packing list, expenses, theme, font, currency) stays on the row untouched
 * and is carried through when the draft is sent.
 *
 * A trip that is already made is edited in place: only the columns step 3
 * shows are written, and stops are updated by id so nothing else on them is
 * lost.
 */

/** Marks a row's `content` as written by step 3. */
export const EDITOR_VERSION = 2

export type EditorSource = { mode: "new" } | { mode: "draft"; id: string } | { mode: "trip"; id: string; slug: string | null }

export interface LoadedPlan {
  source: EditorSource
  draft: PlanDraft
  /** Private: only the owner can open it. Step 3 has no such choice, so it is kept until they pick one. */
  isPrivate: boolean
}

const DAY_MS = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}/

function isoDay(value: unknown): string {
  return typeof value === "string" && ISO.test(value) ? value.slice(0, 10) : ""
}

function daysBetween(start: string, end: string): number {
  if (!start || !end) return 0
  const a = new Date(`${start}T00:00:00Z`).getTime()
  const b = new Date(`${end}T00:00:00Z`).getTime()
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.round((b - a) / DAY_MS)
}

const text = (value: unknown): string => (typeof value === "string" ? value : "")

function emptyDays(count: number): PlanStop[][] {
  return Array.from({ length: Math.max(1, count) }, () => [])
}

function toDays(lists: PlanStop[][]): PlanDay[] {
  return lists.map((stops) => newDay(stops))
}

// ── Drafts ──────────────────────────────────────────────────────────────────

const OLD_STOP_KEYS = new Set(["title", "time", "location", "description", "day"])

/** A stop from the old form's draft: { title, time, location, description, day, requireRsvp }. */
function stopFromOldDraft(a: any, index: number): PlanStop {
  const extra: Record<string, unknown> = {}
  for (const key of Object.keys(a || {})) if (!OLD_STOP_KEYS.has(key)) extra[key] = a[key]
  return {
    id: `o${index}`,
    name: text(a?.title),
    time: /^\d{1,2}:\d{2}/.test(text(a?.time)) ? text(a.time).slice(0, 5) : "",
    address: text(a?.location),
    note: text(a?.description),
    ...(Object.keys(extra).length ? { extra } : {}),
  }
}

const isBlankOldStop = (a: any) => !text(a?.title).trim() && !text(a?.location).trim() && !text(a?.description).trim() && !text(a?.time).trim()

/** A `drafts` row as a step 3 draft, whichever screen wrote it. */
export function draftFromRow(row: any): PlanDraft {
  const content = row?.content && typeof row.content === "object" ? row.content : {}
  const cover = text(row?.cover_image_url)
  if (content.editor === EDITOR_VERSION) {
    const plan = normalizeDraft(content.plan)
    if (plan) return { ...plan, cover: plan.kind === "trip" ? cover : "" }
  }

  // Made in the old form: map its columns across.
  const kind = row?.type === "trip" ? "trip" : "plan"
  const date = isoDay(row?.start_date)
  const old: any[] = (Array.isArray(row?.activities) ? row.activities : []).filter((a: any) => !isBlankOldStop(a))
  let lists: PlanStop[][]
  if (kind === "trip") {
    const numbers = old.map((a) => dayNumber(a?.day) ?? 1)
    const span = date ? daysBetween(date, isoDay(row?.end_date)) + 1 : 1
    lists = emptyDays(Math.max(span, ...numbers, 1))
    old.forEach((a, i) => lists[numbers[i] - 1].push(stopFromOldDraft(a, i)))
  } else {
    lists = [old.map(stopFromOldDraft)]
  }
  return {
    kind,
    title: text(row?.title),
    date,
    place: text(row?.location),
    days: toDays(lists),
    visibility: content.show_on_discover === true ? "public" : "private",
    cover: kind === "trip" ? cover : "",
    starter: null,
  }
}

/** The columns step 3 owns on a `drafts` row. Everything else on the row is left alone. */
export function rowFromDraft(draft: PlanDraft, baseContent: unknown): Record<string, unknown> {
  const content = baseContent && typeof baseContent === "object" ? (baseContent as Record<string, unknown>) : {}
  const cover = /^https?:\/\//.test(draft.cover) ? draft.cover : ""
  return {
    title: draft.title,
    location: draft.place,
    start_date: draft.date || null,
    end_date: draft.date ? endDateIso(draft) : null,
    type: storedKind(draft.kind),
    cover_image_url: cover || null,
    // The older shape, for anything that still reads it.
    activities: draft.days.flatMap((day, index) =>
      day.stops.map((s) => ({
        ...(s.extra || {}),
        title: s.name,
        time: s.time,
        location: s.address,
        description: s.note,
        day: draft.kind === "trip" ? `Day ${index + 1}` : "",
      })),
    ),
    content: {
      ...content,
      editor: EDITOR_VERSION,
      show_on_discover: draft.visibility === "public",
      // The photo lives in storage, not in the row.
      plan: { ...draft, cover: "" },
    },
    updated_at: new Date().toISOString(),
  }
}

/** What an old-form draft carries that step 3 does not show, handed on when it is sent. */
export function draftExtras(row: any): Record<string, unknown> {
  const content = row?.content && typeof row.content === "object" ? row.content : {}
  const packing = Array.isArray(row?.packing_items) ? row.packing_items.filter((p: any) => text(p?.name).trim()) : []
  const expenses = Array.isArray(row?.expenses)
    ? row.expenses
        .map((e: any) => ({ category: text(e?.category) || text(e?.title) || text(e?.description), amount: Number(e?.amount) || 0 }))
        .filter((e: any) => e.amount > 0)
    : []
  return {
    ...(text(row?.description) ? { description: row.description } : {}),
    ...(text(row?.time) ? { time: row.time } : {}),
    ...(packing.length ? { packingItems: packing } : {}),
    ...(expenses.length ? { expenses } : {}),
    ...(typeof content.currency === "string" ? { currency: content.currency } : {}),
    ...(typeof content.theme === "string" ? { theme: content.theme } : {}),
    ...(typeof content.font === "string" ? { font: content.font } : {}),
    ...(typeof content.packing_list_public === "boolean" ? { packingListPublic: content.packing_list_public } : {}),
    ...(typeof content.expenses_public === "boolean" ? { expensesPublic: content.expenses_public } : {}),
    ...(typeof row?.countdown_reminders_enabled === "boolean" ? { countdownRemindersEnabled: row.countdown_reminders_enabled } : {}),
  }
}

// ── Trips that are already made ─────────────────────────────────────────────

function stopFromActivity(a: any, timeZone: string): PlanStop {
  return { id: a.id, name: text(a.title), time: stopTimeInputValue(a.start_time, timeZone), address: text(a.location), note: text(a.description) }
}

/** A made trip or event as a step 3 draft. Stops keep their ids, and sit on the day the trip page shows them on. */
export function draftFromTrip(trip: any, activities: any[]): PlanDraft {
  const date = trip?.date_tbd ? "" : isoDay(trip?.start_date)
  const end = date ? isoDay(trip?.end_date) : ""
  const isTrip = isTripKind(trip?.kind, date || null, end || null)
  // Times and days are read on the trip's own clock, not the editor's.
  const zone = tripTimeZone(trip)
  const stopFrom = (a: any) => stopFromActivity(a, zone)
  let lists: PlanStop[][]
  if (!isTrip) {
    lists = [sortStops(activities).map(stopFrom)]
  } else {
    const groups = groupStopsByDay(activities, zone, date || null).map((g) => {
      let index = 0
      if (g.date && date) {
        const day = `${g.date.getFullYear()}-${String(g.date.getMonth() + 1).padStart(2, "0")}-${String(g.date.getDate()).padStart(2, "0")}`
        index = daysBetween(date, day)
      } else if (g.number) {
        index = g.number - 1
      }
      return { index: Math.max(0, index), stops: g.stops }
    })
    const span = date && end ? daysBetween(date, end) + 1 : 1
    lists = emptyDays(Math.max(span, ...groups.map((g) => g.index + 1), 1))
    for (const g of groups) lists[g.index].push(...g.stops.map(stopFrom))
  }
  return {
    kind: isTrip ? "trip" : "plan",
    title: text(trip?.title),
    date,
    place: text(trip?.location),
    days: toDays(lists),
    visibility: trip?.show_on_discover === true ? "public" : "private",
    cover: isTrip ? text(trip?.image_url) : "",
    starter: null,
    ...(typeof trip?.show_exact_addresses === "boolean" ? { showAddresses: trip.show_exact_addresses } : {}),
    ...(typeof trip?.show_notes_public === "boolean" ? { showNotes: trip.show_notes_public } : {}),
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface TripChanges {
  trip: Record<string, unknown>
  update: { id: string; values: Record<string, unknown> }[]
  insert: Record<string, unknown>[]
  remove: string[]
  /**
   * Story 63: the exact address of every stop kept, written to stop_addresses
   * as typed ("" removes it). The database also keeps it from
   * activities.location; this covers an address changed to its own area.
   */
  addresses: { id: string; address: string }[]
}

/** A plan's stops as they were when it was opened. */
export interface OpenedStops {
  draft: PlanDraft
  /** Each stop's stored order_index. */
  order: Record<string, number | null>
}

/** The columns a stop's own fields fill. */
type StopValues = ReturnType<typeof stopValues>

function stopValues(draft: PlanDraft, stop: PlanStop, dayIndex: number, date: string | null, zone: string, existing: boolean) {
  return {
    title: stop.name.trim(),
    location: stop.address.trim() || null,
    // Story 90: the note goes to stop_notes (migration 130); "" clears it there.
    description: stop.note.trim() || (existing ? "" : null),
    start_time: stop.time && date ? stopStartTime(date, stop.time, zone) : null,
    day: draft.kind === "trip" ? `Day ${dayIndex + 1}` : null,
  }
}

function stopsAsOpened(draft: PlanDraft, zone: string): Map<string, StopValues> {
  return new Map(draft.days.flatMap((day, i) => day.stops.map((stop) => [stop.id, stopValues(draft, stop, i, dayDateIso(draft, i), zone, true)] as const)))
}

const allIds = (draft: PlanDraft) => draft.days.flatMap((day) => day.stops.map((s) => s.id)).join()

/**
 * What saving an edit writes. Stops that were already there are updated by
 * id; new ones are added; only stops the person deleted are removed. A stop
 * whose name was cleared is left as it was.
 */
export function tripChanges(draft: PlanDraft, originalStopIds: string[], opts: {
    makePublic: boolean
    /** The zone saved on the trip, or null for a trip from before zones were saved. */
    tripTimeZone: string | null
    /** The editor's own zone, given to a trip that has none. */
    viewerTimeZone?: string
    /**
     * Story 118: the plan as it was opened. With it, a stop is written only
     * where it was changed here, so what someone else saved meanwhile on the
     * other stops is kept, and the last save wins stop by stop.
     */
    before?: OpenedStops
  },): TripChanges {
  // A trip keeps its zone: every stop is written on that one clock.
  const savedZone = opts.tripTimeZone || opts.viewerTimeZone || null
  const zone = tripTimeZone({ timezone: savedZone })
  const kept = new Set<string>()
  const update: TripChanges["update"] = []
  const insert: TripChanges["insert"] = []
  const addresses: TripChanges["addresses"] = []
  const original = new Set(originalStopIds)
  const before = opts.before ? stopsAsOpened(opts.before.draft, zone) : null
  // A trip that gets its zone now has every time written on that clock.
  const rewriteTimes = !opts.tripTimeZone && Boolean(savedZone)
  const reordered = before !== null && allIds(draft) !== allIds(opts.before!.draft)
  let order = 0
  draft.days.forEach((day, index) => {
    const date = dayDateIso(draft, index)
    for (const stop of day.stops) {
      const existing = original.has(stop.id)
      if (existing) kept.add(stop.id)
      const position = order++
      if (!stop.name.trim()) continue
      const values = { ...stopValues(draft, stop, index, date, zone, existing), order_index: position }
      const was = existing ? before?.get(stop.id) : undefined
      if (was) {
        const changed: Record<string, unknown> = {}
        for (const key of Object.keys(was) as (keyof StopValues)[]) {
          if (values[key] !== was[key] || (key === "start_time" && rewriteTimes)) changed[key] = values[key]
        }
        if (reordered && opts.before!.order[stop.id] !== position) changed.order_index = position
        if (Object.keys(changed).length) update.push({ id: stop.id, values: changed })
        if ("location" in changed) addresses.push({ id: stop.id, address: stop.address.trim() })
      } else if (existing && UUID.test(stop.id)) {
        update.push({ id: stop.id, values })
        addresses.push({ id: stop.id, address: stop.address.trim() })
      } else insert.push({ ...values, ...(stop.from ? { suggested_from: stop.from } : {}) })
    }
  })
  return {
    trip: {
      title: draft.title.trim(),
      location: draft.place.trim(),
      start_date: draft.date || null,
      end_date: draft.date ? endDateIso(draft) : null,
      date_tbd: !draft.date,
      kind: storedKind(draft.kind),
      show_on_discover: draft.visibility === "public",
      ...(opts.makePublic ? { is_public: true } : {}),
      ...(draft.kind === "trip" ? { image_url: /^https?:\/\//.test(draft.cover) ? draft.cover : null } : {}),
      ...(!opts.tripTimeZone && savedZone ? { timezone: savedZone } : {}),
      // Story 63: only once the trip has the switch (read back as true or false).
      ...(typeof draft.showAddresses === "boolean" ? { show_exact_addresses: draft.visibility === "public" && draft.showAddresses } : {}),
      // Story 90: likewise, once the trip has the notes switch.
      ...(typeof draft.showNotes === "boolean" ? { show_notes_public: draft.visibility === "public" && draft.showNotes } : {}),
      updated_at: new Date().toISOString(),
    },
    update,
    insert,
    remove: originalStopIds.filter((id) => !kept.has(id)),
    addresses,
  }
}

// ── Reading and writing ─────────────────────────────────────────────────────

export interface OpenedPlan extends LoadedPlan {
  /** A draft row's `content`, kept so saving does not drop what the old form put there. */
  baseContent: unknown
  /** What an old-form draft carries on to the trip when sent. */
  extras: Record<string, unknown>
  /** The ids of the stops a made trip had when it was opened. */
  stopIds: string[]
  /** The time zone saved on a made trip, or null. */
  timeZone: string | null
  /** Each stop's stored order_index on a made trip. */
  order: Record<string, number | null>
}

type OpenedTrip = OpenedPlan & { source: Extract<EditorSource, { mode: "trip" }> }

/** A made trip's row as the editor opens it, with its stops, exact addresses and notes. */
async function openTrip(supabase: SupabaseClient, trip: any): Promise<OpenedTrip> {
  const { data: activities, error } = await supabase.from("activities").select("*").eq("itinerary_id", trip.id)
  if (error) throw error
  // Story 63: they edit each stop's exact address, not the area others see.
  const { data: exact } = await supabase.from("stop_addresses").select("activity_id, address").eq("itinerary_id", trip.id)
  const addresses = addressMap(exact)
  // Story 90: and each stop's note. A failed read must not open the editor
  // with the notes looking empty.
  const { data: noteRows, error: noteError } = await supabase.from("stop_notes").select("activity_id, note").eq("itinerary_id", trip.id)
  if (noteError && !MISSING_TABLE.has(String(noteError.code))) throw noteError
  const notes = noteMap(noteRows).stops
  const list = (activities || []).map((a: any) => ({
    ...a,
    ...(addresses[a.id] ? { location: addresses[a.id] } : {}),
    ...(notes[a.id] ? { description: notes[a.id] } : {}),
  }))
  return {
    source: { mode: "trip", id: trip.id, slug: trip.slug || null },
    draft: draftFromTrip(trip, list),
    isPrivate: trip.is_public === false,
    baseContent: null,
    extras: {},
    stopIds: list.map((a: any) => a.id),
    timeZone: typeof trip.timezone === "string" && trip.timezone ? trip.timezone : null,
    order: Object.fromEntries(list.map((a: any) => [a.id, a.order_index ?? null])),
  }
}

/** Open a draft, a made trip, or (for old /create addresses) whichever the id turns out to be. Null when it is not theirs or not there. */
export async function openPlan(
  supabase: SupabaseClient,
  userId: string,
  ref: { draft?: string | null; edit?: string | null; id?: string | null },
): Promise<OpenedPlan | null> {
  const draftId = ref.draft || ref.id
  if (draftId && UUID.test(draftId)) {
    const { data: row } = await supabase.from("drafts").select("*").eq("id", draftId).eq("user_id", userId).maybeSingle()
    if (row && row.is_published !== true) {
      return {
        source: { mode: "draft", id: row.id },
        draft: draftFromRow(row),
        isPrivate: row.is_public === false,
        baseContent: row.content,
        extras: draftExtras(row),
        stopIds: [],
        timeZone: null,
        order: {},
      }
    }
  }
  const tripId = ref.edit || ref.id
  if (tripId && UUID.test(tripId)) {
    const { data: trip } = await supabase.from("itineraries").select("*").eq("id", tripId).eq("user_id", userId).maybeSingle()
    if (trip) {
      return openTrip(supabase, trip)
    }
  }
  return null
}

/** Save a draft: a new row the first time, the same row after. Returns the row's id. */
export async function saveDraftRow(
  supabase: SupabaseClient,
  userId: string,
  id: string | null,
  draft: PlanDraft,
  baseContent: unknown,
  signal?: AbortSignal,
  /** For a first save: the id the new row should have, so a repeat of that save lands on the same row. */
  newId?: string,
): Promise<string> {
  const values = rowFromDraft(draft, baseContent)
  if (id) {
    const query = supabase.from("drafts").update(values).eq("id", id).eq("user_id", userId)
    const { error } = await (signal ? query.abortSignal(signal) : query)
    if (error) throw error
    return id
  }
  const fresh = { ...values, user_id: userId, is_public: true }
  const query = (newId ? supabase.from("drafts").upsert({ ...fresh, id: newId }, { onConflict: "id" }) : supabase.from("drafts").insert(fresh)).select("id")
  const { data, error } = await (signal ? query.abortSignal(signal) : query).single()
  if (error || !data) throw error || new Error("draft not saved")
  return data.id
}

/** A request body the browser will still deliver after the page is gone. */
const KEEPALIVE_LIMIT = 60_000

/**
 * The same save as `saveDraftRow` for a draft that already has a row, as a
 * plain request the browser finishes even though the page is closing. The
 * Supabase client cannot do this: its requests die with the page.
 */
export function draftSaveRequest(
  api: { url: string; anonKey: string; accessToken: string },
  userId: string,
  id: string,
  draft: PlanDraft,
  baseContent: unknown,
): { url: string; init: RequestInit } {
  const body = JSON.stringify(rowFromDraft(draft, baseContent))
  return {
    url: `${api.url}/rest/v1/drafts?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`,
    init: {
      method: "PATCH",
      headers: { apikey: api.anonKey, Authorization: `Bearer ${api.accessToken}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body,
      keepalive: body.length <= KEEPALIVE_LIMIT,
    },
  }
}

/** A sent draft is kept, marked as published, and leaves the drafts list. */
export async function markDraftSent(supabase: SupabaseClient, userId: string, id: string): Promise<void> {
  await supabase.from("drafts").update({ is_published: true, published_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId)
}

export async function saveTrip(supabase: SupabaseClient, userId: string, tripId: string, changes: TripChanges): Promise<void> {
  const { error } = await supabase.from("itineraries").update(changes.trip).eq("id", tripId).eq("user_id", userId)
  if (error) throw error
  await writeStops(supabase, userId, tripId, changes)
}

/** Story 118: a co-host's save. Stops and nothing else; refused once the owner has removed them. */
export async function saveStops(supabase: SupabaseClient, userId: string, tripId: string, changes: TripChanges): Promise<void> {
  if (!(await isCohost(supabase, tripId))) throw new CohostEndedError()
  await writeStops(supabase, userId, tripId, changes)
}

/** The owner took them off the co-hosts. */
export class CohostEndedError extends Error {}

async function isCohost(supabase: SupabaseClient, tripId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("plan_access", { p_itinerary_id: tripId, p_guest_token: null, p_share_token: null })
  if (error) throw error
  return data?.cohost === true
}

export interface CohostPlan extends OpenedPlan {
  /** The stops this co-host added: the ones they may delete. */
  mine: string[]
}

/** Story 118: a plan's stops, opened by one of its co-hosts. Null for anyone who isn't one. */
export async function openStops(supabase: SupabaseClient, userId: string, tripId: string): Promise<CohostPlan | null> {
  if (!UUID.test(tripId) || !(await isCohost(supabase, tripId))) return null
  const { data: trip, error } = await supabase.from("itineraries").select("*").eq("id", tripId).maybeSingle()
  if (error) throw error
  if (!trip) return null
  const [plan, { data: credits }] = await Promise.all([
    openTrip(supabase, trip),
    supabase.from("stop_credits").select("activity_id").eq("itinerary_id", tripId).eq("added_by", userId),
  ])
  return { ...plan, mine: (credits || []).map((c: any) => c.activity_id) }
}

async function writeStops(supabase: SupabaseClient, userId: string, tripId: string, changes: TripChanges): Promise<void> {
  // A stop someone else deleted meanwhile stays deleted.
  const gone = new Set<string>()
  for (const { id, values } of changes.update) {
    const { data, error: e } = await supabase.from("activities").update(values).eq("id", id).eq("itinerary_id", tripId).select("id")
    if (e) throw e
    if (Array.isArray(data) && data.length === 0) gone.add(id)
  }
  if (changes.insert.length) {
    const { error: e } = await supabase.from("activities").insert(changes.insert.map((v) => ({ ...v, itinerary_id: tripId, user_id: userId })))
    if (e) throw e
  }
  if (changes.remove.length) {
    const { error: e } = await supabase.from("activities").delete().in("id", changes.remove).eq("itinerary_id", tripId)
    if (e) throw e
  }
  // Story 63: each kept stop's exact address, as typed.
  const keep = (changes.addresses ?? []).filter((a) => a.address && !gone.has(a.id))
  const clear = (changes.addresses ?? []).filter((a) => !a.address).map((a) => a.id)
  if (keep.length) {
    const { error: e } = await supabase
      .from("stop_addresses")
      .upsert(keep.map((a) => ({ activity_id: a.id, itinerary_id: tripId, address: a.address })), { onConflict: "activity_id" })
    if (e && !MISSING_TABLE.has(String(e.code))) throw e
  }
  if (clear.length) {
    const { error: e } = await supabase.from("stop_addresses").delete().in("activity_id", clear).eq("itinerary_id", tripId)
    if (e && !MISSING_TABLE.has(String(e.code))) throw e
  }
}

/** Before migration 123 there is no stop_addresses table: nothing to keep apart yet. */
const MISSING_TABLE = new Set(["PGRST205", "42P01"])
