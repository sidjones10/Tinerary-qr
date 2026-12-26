import { describe, expect, it } from "vitest"
import { draftExtras, draftFromRow, draftFromTrip, EDITOR_VERSION, rowFromDraft, tripChanges } from "@/lib/draft-store"
import { stopStartTime } from "@/lib/stop-times"
import { createRedirect, draftHref, editHref, newDay, newStop, saveStateText, stopsToSend, type PlanDraft } from "@/lib/start-flow"

// A draft as the old /create form saved it.
const oldRow = {
  id: "94477470-bc63-4ae7-a603-e104b2e5db40",
  title: "paris",
  description: "four days of bread",
  location: "Paris, France",
  start_date: "2026-06-06",
  end_date: "2026-06-09",
  time: "14:00",
  type: "trip",
  is_public: true,
  countdown_reminders_enabled: false,
  cover_image_url: "https://x.supabase.co/c.jpg",
  content: { font: "default", theme: "plane", currency: "EUR", split_count: 2, expenses_public: true, packing_list_public: false, share_precise_location: true },
  activities: [
    { day: "Day 1", time: "14:45", title: "touchdown at cdg", location: "CDG", description: "terminal 2", requireRsvp: true },
    { day: "Day 3", time: "", title: "louvre", location: "", description: "", requireRsvp: false },
    { day: "", time: "", title: "wander", location: "", description: "", requireRsvp: false },
    { day: "", time: "", title: "", location: "", description: "", requireRsvp: false },
  ],
  packing_items: [{ name: "passport", checked: false }, { name: "", checked: false }],
  expenses: [{ category: "flights", amount: 800 }, { category: "", amount: 0 }],
}

describe("a draft from the old form opens in step 3", () => {
  const draft = draftFromRow(oldRow)

  it("maps the fields across", () => {
    expect(draft).toMatchObject({ kind: "trip", title: "paris", date: "2026-06-06", place: "Paris, France", cover: "https://x.supabase.co/c.jpg", visibility: "private" })
  })

  it("puts each stop on its day, with a day for every date", () => {
    expect(draft.days).toHaveLength(4)
    expect(draft.days.map((d) => d.stops.map((s) => s.name))).toEqual([["touchdown at cdg", "wander"], [], ["louvre"], []])
    expect(draft.days[0].stops[0]).toMatchObject({ time: "14:45", address: "CDG", note: "terminal 2", extra: { requireRsvp: true } })
  })

  it("drops only the empty placeholder row", () => {
    expect(draft.days.flatMap((d) => d.stops)).toHaveLength(3)
  })

  it("carries what step 3 does not show on to the trip", () => {
    expect(draftExtras(oldRow)).toEqual({
      description: "four days of bread",
      time: "14:00",
      packingItems: [{ name: "passport", checked: false }],
      expenses: [{ category: "flights", amount: 800 }],
      currency: "EUR",
      theme: "plane",
      font: "default",
      packingListPublic: false,
      expensesPublic: true,
      countdownRemindersEnabled: false,
    })
    expect(stopsToSend(draft)[0]).toMatchObject({ title: "touchdown at cdg", requireRsvp: true })
  })

  it("keeps an event as one list and grows a trip to fit a late day", () => {
    const event = draftFromRow({ ...oldRow, type: "event", end_date: "2026-06-06" })
    expect(event.kind).toBe("plan")
    expect(event.days).toHaveLength(1)
    expect(event.days[0].stops).toHaveLength(3)
    expect(event.cover).toBe("")
    const short = draftFromRow({ ...oldRow, start_date: null, end_date: null })
    expect(short.date).toBe("")
    expect(short.days).toHaveLength(3)
  })

  it("opens an empty row without falling over", () => {
    const blank = draftFromRow({ id: "x" })
    expect(blank).toMatchObject({ kind: "plan", title: "", date: "", place: "" })
    expect(blank.days).toHaveLength(1)
  })
})

describe("saving a draft from step 3", () => {
  const draft = draftFromRow(oldRow)
  const row = rowFromDraft({ ...draft, title: "paris!", visibility: "private" }, oldRow.content)

  it("fills the older columns so every list still reads it", () => {
    expect(row).toMatchObject({ title: "paris!", location: "Paris, France", start_date: "2026-06-06", end_date: "2026-06-09", type: "trip", cover_image_url: "https://x.supabase.co/c.jpg" })
    expect((row.activities as any[])[0]).toEqual({ requireRsvp: true, title: "touchdown at cdg", time: "14:45", location: "CDG", description: "terminal 2", day: "Day 1" })
  })

  it("keeps what the old form put in content, and never touches the other columns", () => {
    const content = row.content as any
    expect(content).toMatchObject({ theme: "plane", currency: "EUR", split_count: 2, editor: EDITOR_VERSION, show_on_discover: false })
    for (const key of ["description", "time", "packing_items", "expenses", "is_public", "countdown_reminders_enabled", "user_id", "created_at"]) {
      expect(row).not.toHaveProperty(key)
    }
  })

  it("opens again exactly as it was left", () => {
    const again = draftFromRow({ ...oldRow, ...row })
    expect(again.title).toBe("paris!")
    expect(again.visibility).toBe("private")
    expect(again.days.map((d) => d.stops.map((s) => s.name))).toEqual([["touchdown at cdg", "wander"], [], ["louvre"], []])
    expect(again.days[0].stops[0].id).toBe(draft.days[0].stops[0].id)
  })

  it("never stores a photo's data in the row", () => {
    const withData = rowFromDraft({ ...draft, cover: "data:image/png;base64,AAAA" }, null)
    expect(withData.cover_image_url).toBeNull()
    expect((withData.content as any).plan.cover).toBe("")
  })
})

const A = "11111111-1111-4111-8111-111111111111"
const B = "22222222-2222-4222-8222-222222222222"
const C = "33333333-3333-4333-8333-333333333333"
const TZ = "America/Chicago"
const at = (day: number, hour: number) => stopStartTime(`2027-03-0${day}`, `${hour}:30`, TZ)
const trip = { id: "t", title: "austin", location: "austin, tx", start_date: "2027-03-05", end_date: "2027-03-07", kind: null, date_tbd: false, is_public: true, show_on_discover: true, image_url: "https://x/c.jpg", timezone: TZ }
const activities = [
  { id: B, title: "dinner", location: "s congress", description: "book", start_time: at(5, 19), day: "Day 1", order_index: 1 },
  { id: A, title: "check in", location: null, description: null, start_time: at(5, 15), day: "Day 1", order_index: 0 },
  { id: C, title: "brunch", location: null, description: null, start_time: at(7, 11), day: "Day 3", order_index: 2 },
]

describe("a made trip opens in step 3", () => {
  const draft = draftFromTrip(trip, activities)

  it("maps the trip and keeps each stop's id and day", () => {
    expect(draft).toMatchObject({ kind: "trip", title: "austin", place: "austin, tx", date: "2027-03-05", visibility: "public", cover: "https://x/c.jpg" })
    expect(draft.days.map((d) => d.stops.map((s) => s.id))).toEqual([[A, B], [], [C]])
    expect(draft.days[0].stops[1]).toMatchObject({ name: "dinner", time: "19:30", address: "s congress", note: "book" })
  })

  it("treats one day with no kind as an event, and no date as no date", () => {
    const event = draftFromTrip({ ...trip, end_date: "2027-03-05" }, activities.slice(0, 2))
    expect(event.kind).toBe("plan")
    expect(event.days).toHaveLength(1)
    const undated = draftFromTrip({ ...trip, kind: "trip", date_tbd: true }, [{ id: A, title: "a", day: "Day 2", start_time: null, order_index: 0 }])
    expect(undated.date).toBe("")
    expect(undated.days.map((d) => d.stops.length)).toEqual([0, 1])
  })

  it("saving with no edits changes nothing about the stops", () => {
    const changes = tripChanges(draft, [A, B, C], { makePublic: false, tripTimeZone: TZ })
    expect(changes.insert).toEqual([])
    expect(changes.remove).toEqual([])
    expect(changes.update.map((u) => u.id)).toEqual([A, B, C])
    expect(changes.update[1].values).toEqual({ title: "dinner", location: "s congress", description: "book", start_time: at(5, 19), day: "Day 1", order_index: 1 })
    expect(changes.trip).toMatchObject({ title: "austin", start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false, kind: "trip", show_on_discover: true, image_url: "https://x/c.jpg" })
    expect(changes.trip).not.toHaveProperty("is_public")
    expect(changes.trip).not.toHaveProperty("timezone")
    expect(changes.trip).not.toHaveProperty("description")
  })

  it("adds new stops, removes only deleted ones, and leaves a blanked stop alone", () => {
    const edited: PlanDraft = {
      ...draft,
      days: [newDay([{ ...draft.days[0].stops[0], name: "  " }]), newDay([newStop("hike")]), draft.days[2]],
    }
    const changes = tripChanges(edited, [A, B, C], { makePublic: true, tripTimeZone: null, viewerTimeZone: TZ })
    expect(changes.remove).toEqual([B])
    expect(changes.update.map((u) => u.id)).toEqual([C])
    expect(changes.insert).toEqual([{ title: "hike", location: null, description: null, start_time: null, day: "Day 2", order_index: 1 }])
    expect(changes.trip).toMatchObject({ is_public: true, timezone: "America/Chicago" })
  })

  it("story 90: a cleared note on a kept stop is written as an empty string, which clears it in stop_notes", () => {
    const cleared: PlanDraft = {
      ...draft,
      days: [newDay([draft.days[0].stops[0], { ...draft.days[0].stops[1], note: "  " }]), draft.days[1], draft.days[2]],
    }
    const dinner = tripChanges(cleared, [A, B, C], { makePublic: false, tripTimeZone: TZ }).update.find((u) => u.id === B)!
    expect(dinner.values.description).toBe("")
  })

  it("story 90: the notes switch is saved only once the trip has it", () => {
    expect(tripChanges(draft, [A, B, C], { makePublic: false, tripTimeZone: TZ }).trip).not.toHaveProperty("show_notes_public")
    expect(tripChanges({ ...draft, showNotes: true }, [A, B, C], { makePublic: false, tripTimeZone: TZ }).trip).toMatchObject({ show_notes_public: true })
    expect(draftFromTrip({ ...trip, show_notes_public: true }, activities).showNotes).toBe(true)
  })

  it("moving a stop to another day moves its date with it", () => {
    const moved: PlanDraft = { ...draft, days: [newDay([draft.days[0].stops[0]]), newDay([draft.days[0].stops[1]]), draft.days[2]] }
    const dinner = tripChanges(moved, [A, B, C], { makePublic: false, tripTimeZone: TZ }).update.find((u) => u.id === B)!
    expect(dinner.values).toMatchObject({ day: "Day 2", start_time: at(6, 19) })
  })
})

describe("addresses", () => {
  it("opens drafts and trips in step 3, and sends old /create addresses there", () => {
    expect(draftHref("abc")).toBe("/start/plan?draft=abc")
    expect(editHref("abc")).toBe("/start/plan?edit=abc")
    expect(createRedirect(null)).toBe("/start")
    expect(createRedirect("abc")).toBe("/start/plan?id=abc")
    expect(createRedirect("abc", true)).toBe("/start/plan?id=abc&stolen=1")
  })

  it("says how the draft is doing", () => {
    expect(saveStateText("saving")).toBe("saving…")
    expect(saveStateText("saved")).toBe("saved")
    expect(saveStateText("idle")).toBe("")
    expect(saveStateText("failed")).toContain("not saved")
  })
})

describe("story 118: only what was changed here is written", () => {
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"]
  const zone = "America/Chicago"
  const at = (day: string, time: string) => stopStartTime(day, time, zone)
  const trip = { title: "lake", kind: "trip", start_date: "2027-07-01", end_date: "2027-07-02", timezone: zone }
  const rows = [
    { id: ids[0], title: "the house", location: "Austin, TX", description: "key", start_time: at("2027-07-01", "10:00"), day: "Day 1", order_index: 0 },
    { id: ids[1], title: "tacos", location: null, description: null, start_time: at("2027-07-01", "12:00"), day: "Day 1", order_index: 1 },
    { id: ids[2], title: "kayaks", location: null, description: null, start_time: at("2027-07-02", "09:00"), day: "Day 2", order_index: 2 },
  ]
  const draft = draftFromTrip(trip, rows)
  const before = { draft, order: Object.fromEntries(rows.map((r) => [r.id, r.order_index])) }
  const changes = (next: PlanDraft) => tripChanges(next, ids, { makePublic: false, tripTimeZone: zone, before })
  const withDays = (days: PlanDraft["days"]): PlanDraft => ({ ...draft, days })

  it("nothing touched, nothing written", () => {
    expect(changes(draft)).toMatchObject({ update: [], insert: [], remove: [], addresses: [] })
  })

  it("one stop's title: that stop's title and nothing else", () => {
    const next = withDays(draft.days.map((d) => ({ ...d, stops: d.stops.map((s) => (s.id === ids[1] ? { ...s, name: "tacos al pastor" } : s)) })))
    expect(changes(next)).toMatchObject({ update: [{ id: ids[1], values: { title: "tacos al pastor" } }], addresses: [] })
    expect(Object.keys(changes(next).update[0].values)).toEqual(["title"])
  })

  it("an address goes with its exact copy; a cleared note is cleared", () => {
    const next = withDays(draft.days.map((d) => ({ ...d, stops: d.stops.map((s) => (s.id === ids[0] ? { ...s, address: "9 Pine St, Austin, TX", note: "" } : s)) })))
    expect(changes(next).update).toEqual([{ id: ids[0], values: { location: "9 Pine St, Austin, TX", description: "" } }])
    expect(changes(next).addresses).toEqual([{ id: ids[0], address: "9 Pine St, Austin, TX" }])
  })

  it("a new stop in the middle moves the ones after it, by order only", () => {
    const added = { ...newStop(), name: "swim" }
    const next = withDays([{ ...draft.days[0], stops: [draft.days[0].stops[0], added, draft.days[0].stops[1]] }, draft.days[1]])
    const out = changes(next)
    expect(out.insert).toHaveLength(1)
    expect(out.update).toEqual([{ id: ids[1], values: { order_index: 2 } }, { id: ids[2], values: { order_index: 3 } }])
  })

  it("moved to another day: its day, time and order", () => {
    const [a, b] = draft.days[0].stops
    const out = changes(withDays([{ ...draft.days[0], stops: [a] }, { ...draft.days[1], stops: [...draft.days[1].stops, b] }]))
    expect(out.update.find((u) => u.id === ids[1])!.values).toEqual({ day: "Day 2", start_time: at("2027-07-02", "12:00"), order_index: 2 })
    expect(out.update.find((u) => u.id === ids[2])!.values).toEqual({ order_index: 1 })
  })

  it("new dates still move every time; a plan given its first zone gets every time rewritten", () => {
    expect(changes({ ...draft, date: "2027-08-01" }).update).toHaveLength(3)
    const first = tripChanges(draft, ids, { makePublic: false, tripTimeZone: null, viewerTimeZone: zone, before })
    expect(first.update.map((u) => Object.keys(u.values))).toEqual([["start_time"], ["start_time"], ["start_time"]])
  })
})
