import { describe, expect, it } from "vitest"
import {
  addedByLine,
  balanceHeadline,
  buildSplits,
  categoryTotals,
  debtText,
  eachLine,
  expensesCsv,
  myBalance,
  openSection,
  packedLine,
  settleUp,
  netBalances,
  everyoneBalances,
  payerOptions,
  paymentText,
  photosLine,
  sectionIsPublic,
  sectionsOnText,
  shownSections,
  splitLine,
  splitOptions,
  timeAgo,
  toTripExtras,
  visibilityLabel,
  type TripExpense,
  type TripExtras,
} from "@/lib/trip-extras"

const base = (over: Partial<TripExtras> = {}): TripExtras => ({
  canAddExpense: true,
  canPost: true,
  canWritePacking: true,
  role: "owner",
  you: "maya",
  onDiscover: false,
  photosPublic: false,
  currency: "USD",
  on: { photos: true, packing: true, expenses: true, comments: true },
  ...over,
})

const people = [
  { id: "maya", name: "Maya", going: true },
  { id: "jo", name: "Jo", going: true },
  { id: "priya", name: "Priya", going: true },
  { id: "sam", name: "Sam", going: true },
]

const split = (ids: string[], amount: number, paidBy: string) =>
  ids.map((id) => ({ user_id: id, amount, paid: id === paidBy }))
const E = { currency: "USD", canEdit: true, addedBy: null }

const expenses: TripExpense[] = [
  { id: "1", title: "hotel deposit", amount: 240, ...E, date: "2026-03-01", category: "accommodation", paid_by: "maya", splits: split(["maya", "jo", "priya", "sam"], 60, "maya") },
  { id: "2", title: "pizza", amount: 84, ...E, date: "2026-03-12", category: "food", paid_by: "jo", splits: split(["maya", "jo", "priya", "sam"], 21, "jo") },
  { id: "3", title: "karaoke room", amount: 96, ...E, date: "2026-03-13", category: "activities", paid_by: "maya", splits: split(["maya", "jo", "priya", "sam"], 24, "maya") },
]

describe("who sees which section", () => {
  it("keeps everything group only, group photos too (story 91)", () => {
    expect(sectionIsPublic("photos", false, true)).toBe(false)
    expect(sectionIsPublic("photos", true)).toBe(false)
    expect(sectionIsPublic("photos", true, true)).toBe(false)
    expect(sectionIsPublic("packing", true, true)).toBe(false)
    expect(sectionIsPublic("expenses", true, true)).toBe(false)
    expect(sectionIsPublic("comments", true, true)).toBe(false)
    expect(visibilityLabel("comments", true)).toBe("group only")
    expect(visibilityLabel("photos", true)).toBe("group only")
    expect(visibilityLabel("photos", true, true)).toBe("group only")
  })

  it("shows the owner and the group every switched-on section", () => {
    expect(shownSections(base())).toEqual(["photos", "packing", "expenses", "comments"])
    expect(shownSections(base({ role: "group", on: { photos: false, packing: true, expenses: false, comments: true } }))).toEqual(["packing", "comments"])
  })

  it("shows a visitor only the public ones", () => {
    expect(shownSections(base({ role: "visitor", onDiscover: true }))).toEqual([])
    expect(shownSections(base({ role: "visitor", onDiscover: true, photosPublic: true }))).toEqual([])
    expect(shownSections(base({ role: "visitor", onDiscover: false }))).toEqual([])
  })

  it("opens one section at a time", () => {
    expect(openSection(["photos", "comments"], null)).toBe("photos")
    expect(openSection(["photos", "comments"], "comments")).toBe("comments")
    expect(openSection(["photos"], "expenses")).toBe("photos")
    expect(openSection([], null)).toBeNull()
  })

  it("counts the sections that are on", () => {
    expect(sectionsOnText(base({ on: { photos: true, packing: false, expenses: false, comments: true } }))).toBe("2 of 4 sections on")
  })

  it("reads the database answer and refuses a stranger", () => {
    expect(toTripExtras(null)).toBeNull()
    expect(toTripExtras({ role: "nobody" })).toBeNull()
    const got = toTripExtras({ role: "visitor", on_discover: true, on: { photos: true }, photos: [{ id: 1, url: "u", by: "Maya", can_remove: true }] })
    expect(got?.on).toEqual({ photos: true, packing: false, expenses: false, comments: false })
    expect(got?.photos?.[0].by).toBe("Maya")
    expect(got?.expenses).toBeUndefined()
  })
})

describe("words", () => {
  it("says who the photos are from", () => {
    const p = (by: string, id: string) => ({ id, url: "", by, canRemove: false })
    expect(photosLine([p("Maya", "1")])).toBe("1 photo from Maya")
    expect(photosLine([p("Maya", "1"), p("Jo", "2"), p("Priya", "3"), p("Maya", "4")])).toBe("4 photos from Maya, Jo and Priya")
    expect(photosLine([p("a", "1"), p("b", "2"), p("c", "3"), p("d", "4")])).toBe("4 photos from a, b and 2 others")
  })

  it("counts what is packed", () => {
    expect(packedLine([{ id: "1", name: "x", quantity: 1, ticked: true, canRemove: false }, { id: "2", name: "y", quantity: 1, ticked: false, canRemove: false }])).toBe("1 of 2 packed")
  })

  it("says how long ago", () => {
    const now = new Date("2026-03-12T12:00:00Z")
    expect(timeAgo("2026-03-12T11:59:40Z", now)).toBe("just now")
    expect(timeAgo("2026-03-12T11:40:00Z", now)).toBe("20m ago")
    expect(timeAgo("2026-03-12T10:00:00Z", now)).toBe("2h ago")
    expect(timeAgo("2026-03-10T10:00:00Z", now)).toBe("2d ago")
  })
})

describe("expenses", () => {
  it("splits equally to the cent", () => {
    const { splits, error } = buildSplits(100, "equal", ["a", "b", "c"])
    expect(error).toBe("")
    expect(splits.map((s) => s.amount)).toEqual([33.34, 33.33, 33.33])
  })

  it("splits by percentage, shares and exact amounts", () => {
    expect(buildSplits(200, "percentage", ["a", "b"], { a: "75", b: "25" }).splits.map((s) => s.amount)).toEqual([150, 50])
    expect(buildSplits(200, "percentage", ["a", "b"], { a: "75", b: "20" }).error).toMatch(/100/)
    expect(buildSplits(90, "shares", ["a", "b"], { a: "2" }).splits.map((s) => s.amount)).toEqual([60, 30])
    expect(buildSplits(90, "custom", ["a", "b"], { a: "50", b: "40" }).splits.map((s) => s.amount)).toEqual([50, 40])
    expect(buildSplits(90, "custom", ["a", "b"], { a: "50", b: "30" }).error).toMatch(/add up/)
    expect(buildSplits(90, "equal", []).error).toMatch(/one person/)
  })

  it("settles everything in the fewest payments", () => {
    // maya +231, jo -21, priya -105, sam -105
    expect(Object.fromEntries(netBalances(expenses))).toEqual({ maya: 23100, jo: -2100, priya: -10500, sam: -10500 })
    const debts = settleUp(expenses)
    expect(debts).toEqual([
      { from: "priya", to: "maya", amount: 105 },
      { from: "sam", to: "maya", amount: 105 },
      { from: "jo", to: "maya", amount: 21 },
    ])
    expect(debtText(debts[2], people, "maya")).toBe("Jo owes you")
    expect(debtText(debts[2], people, "jo")).toBe("you owe Maya")
    expect(debtText(debts[2], people, "sam")).toBe("Jo owes Maya")
  })

  it("never needs more payments than people minus one", () => {
    const tangle: TripExpense[] = [
      { id: "a", title: "a", amount: 90, ...E, date: "", category: "other", paid_by: "maya", splits: split(["maya", "jo", "priya"], 30, "maya") },
      { id: "b", title: "b", amount: 90, ...E, date: "", category: "other", paid_by: "jo", splits: split(["maya", "jo", "priya"], 30, "jo") },
      { id: "c", title: "c", amount: 30, ...E, date: "", category: "other", paid_by: "priya", splits: split(["maya", "jo", "priya"], 10, "priya") },
    ]
    const debts = settleUp(tangle)
    expect(debts.length).toBeLessThanOrEqual(2)
    expect(debts).toEqual([
      { from: "priya", to: "jo", amount: 20 },
      { from: "priya", to: "maya", amount: 20 },
    ])
  })

  it("takes a payment marked as paid off what is owed", () => {
    const pay = [{ id: "p", from: "jo", to: "maya", amount: 21, at: "", canUndo: true }]
    expect(settleUp(expenses, pay).some((d) => d.from === "jo")).toBe(false)
    expect(myBalance(expenses, "maya", pay).net).toBe(210)
    expect(paymentText(pay[0], people, "maya")).toBe("Jo paid you")
    expect(paymentText(pay[0], people, "jo")).toBe("you paid Maya")
    const rows = everyoneBalances(expenses, pay, people, "maya", "USD")
    expect(rows[0]).toEqual({ id: "maya", name: "Maya (you)", detail: "paid $336.00 · share $105.00", net: "+$210.00" })
    expect(rows.find((r) => r.id === "jo")?.net).toBe("settled")
    expect(rows.find((r) => r.id === "sam")?.net).toBe("-$105.00")
  })

  it("leaves out shares already settled the old way", () => {
    const settled = expenses.map((e) => ({ ...e, splits: e.splits.map((s) => ({ ...s, paid: true })) }))
    expect(settleUp(settled)).toEqual([])
    expect(balanceHeadline(myBalance(settled, "maya"), "USD")).toBe("you’re settled up")
  })

  it("gives your balance", () => {
    const b = myBalance(expenses, "maya")
    expect(b).toEqual({ total: 420, paid: 336, share: 105, net: 231 })
    expect(balanceHeadline(b, "USD")).toBe("you are owed $231.00")
    expect(balanceHeadline(myBalance(expenses, "sam"), "USD")).toBe("you owe $105.00")
  })

  it("describes a split", () => {
    expect(splitLine(expenses[0], people)).toBe("split 4 ways · everyone going")
    expect(eachLine(expenses[0])).toBe("$60.00 each")
    const uneven = { ...expenses[0], splits: [{ user_id: "maya", amount: 200, paid: true }, { user_id: "jo", amount: 40, paid: false }] }
    expect(splitLine(uneven, people)).toBe("split 2 ways")
    expect(eachLine(uneven)).toBe("uneven split")
  })

  it("totals by category and exports csv", () => {
    const totals = categoryTotals(expenses)
    expect(totals[0]).toEqual({ value: "accommodation", label: "accommodation", total: 240, percent: 57.1 })
    const csv = expensesCsv([{ ...expenses[0], title: 'hotel, "deposit"' }], people)
    expect(csv.split("\n")[0]).toBe("date,description,category,paid by,amount,currency")
    expect(csv.split("\n")[1]).toBe('2026-03-01,"hotel, ""deposit""",accommodation,Maya,240.00,USD')
  })
})

describe("story 118: expenses anyone on the plan adds", () => {
  const ids = (list: { id: string }[]) => list.map((p) => p.id)
  const guest = { id: "g1", name: "ana", going: false, guest: true }
  const plan = base({
    you: "jo",
    role: "group",
    people,
    payers: [{ id: "maya", name: "Maya", going: false }, { id: "jo", name: "Jo", going: false }, { id: "mo", name: "Mo", going: false }, guest],
  })
  const byGuest: TripExpense = {
    id: "9", title: "tacos", amount: 30, ...E, date: "2026-03-13", category: "food", paid_by: "g1",
    splits: [{ user_id: "maya", amount: 10, paid: false }, { user_id: "jo", amount: 10, paid: false }, { user_id: "g1", amount: 10, paid: true }],
  }

  it("says who added it only when it wasn't the owner", () => {
    expect(addedByLine({ ...byGuest, addedBy: "Jo" })).toBe("added by Jo")
    expect(addedByLine(byGuest)).toBe("")
  })

  it("anyone on the plan can be the one who paid, you first", () => {
    expect(ids(payerOptions(plan, null))).toEqual(["jo", "maya", "mo", "g1"])
    // Someone who has since left stays pickable on what they paid.
    expect(ids(payerOptions({ ...plan, people: [...people, { id: "lee", name: "Lee", going: false }] }, { ...byGuest, paid_by: "lee" }))).toContain("lee")
    // Before the database answers with payers: the people who are in.
    expect(ids(payerOptions({ ...plan, payers: undefined }, null))).toEqual(["jo", "maya", "priya", "sam"])
  })

  it("only people who are in can be in the split, and a first-name guest when they paid", () => {
    expect(ids(splitOptions(plan, null, "jo"))).toEqual(["jo", "maya", "priya", "sam"])
    expect(ids(splitOptions(plan, null, "g1"))).toEqual(["jo", "maya", "priya", "sam", "g1"])
    expect(ids(splitOptions({ ...plan, people: [...people, guest] }, byGuest, "maya"))).not.toContain("g1")
  })

  it("people owe a first-name guest who paid, never the other way", () => {
    expect(settleUp([byGuest])).toEqual([{ from: "jo", to: "g1", amount: 10 }, { from: "maya", to: "g1", amount: 10 }])
    expect(settleUp([byGuest], [{ id: "p", from: "jo", to: "g1", amount: 10, at: "", canUndo: true }])).toEqual([{ from: "maya", to: "g1", amount: 10 }])
  })

  it("reads what this person may do, and falls back to the old rule", () => {
    const raw = { role: "group", you: "jo", on: {} }
    expect(toTripExtras({ ...raw, can_post: true, can_write_packing: false })).toMatchObject({ canPost: true, canWritePacking: false })
    expect(toTripExtras(raw)).toMatchObject({ canPost: true, canWritePacking: true })
    expect(toTripExtras({ ...raw, you: null })).toMatchObject({ canPost: false, canWritePacking: false })
  })
})
