// Trip extras: the optional sections below the plan. Pure rules and words;
// the reads and writes live in trip-extras-data.ts.

export type ExtraSection = "photos" | "packing" | "expenses" | "comments"
export type ExtrasRole = "owner" | "group" | "visitor"

export const SECTIONS: ExtraSection[] = ["photos", "packing", "expenses", "comments"]

export const SECTION_NAME: Record<ExtraSection, string> = {
  photos: "photos",
  packing: "packing list",
  expenses: "expenses",
  comments: "comments",
}

export interface TripPhoto {
  id: string
  url: string
  caption?: string | null
  by: string
  /** The trip day it is filed under, or null for no day. Always null on an event. */
  day?: number | null
  width?: number | null
  height?: number | null
  canRemove: boolean
  /** Whoever added it, and the owner, can change the caption and day. */
  canEdit?: boolean
}

export interface PackingItem {
  id: string
  name: string
  quantity: number
  ticked: boolean
  canRemove: boolean
}

export interface TripComment {
  id: string
  name: string
  text: string
  at: string
  /** Its words were changed after it was posted. */
  edited: boolean
  /** Only whoever wrote it. */
  canEdit: boolean
  canRemove: boolean
}

export interface ExpenseSplit {
  user_id: string
  amount: number
  paid: boolean
}

export interface TripExpense {
  id: string
  title: string
  amount: number
  currency: string
  date: string
  category: string
  paid_by: string | null
  /** Who added it, when it wasn't the owner. */
  addedBy: string | null
  /** The owner, a co-host, or whoever added it. */
  canEdit: boolean
  splits: ExpenseSplit[]
}

/** A record that two people settled up outside the app. */
export interface ExpensePayment {
  id: string
  from: string
  to: string
  amount: number
  at: string
  canUndo: boolean
}

export interface ExpensePerson {
  id: string
  name: string
  /** In, with an account. Only these people can be put in a new split. */
  going: boolean
  /** Only a first name, no account. Can have paid for something, never owes. */
  guest?: boolean
}

export interface TripExtras {
  role: ExtrasRole
  you: string | null
  /** The trip is public. */
  onDiscover: boolean
  /** Story 62: on a public trip, the owner made photos public too. */
  photosPublic: boolean
  currency: string
  on: Record<ExtraSection, boolean>
  photos?: TripPhoto[]
  packing?: PackingItem[]
  comments?: TripComment[]
  expenses?: TripExpense[]
  payments?: ExpensePayment[]
  /** Everyone signed in and on the plan can add an expense. */
  canAddExpense: boolean
  people?: ExpensePerson[]
  /** Who could have paid: people on the plan, guests with only a first name too. */
  payers?: ExpensePerson[]
  /** Signed in and on the plan: can add photos and comments, and tick the packing list. */
  canPost: boolean
  /** The owner and co-hosts write the packing list. */
  canWritePacking: boolean
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""))
  return Number.isFinite(n) ? n : 0
}

/** The database answer, made safe to draw. Null when the trip is not theirs to see. */
export function toTripExtras(raw: unknown): TripExtras | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (r.role !== "owner" && r.role !== "group" && r.role !== "visitor") return null
  const on = (r.on ?? {}) as Record<string, unknown>
  const list = <T,>(v: unknown, map: (row: Record<string, unknown>) => T): T[] | undefined =>
    Array.isArray(v) ? v.map((row) => map((row ?? {}) as Record<string, unknown>)) : undefined
  const you = typeof r.you === "string" ? r.you : null
  const person = (p: Record<string, unknown>): ExpensePerson => ({
    id: String(p.id),
    name: String(p.name ?? "someone"),
    going: p.going === true,
    guest: p.guest === true,
  })
  // Until migration 147 the database doesn't say; the rule was "signed in and in the group".
  const mayWrite = (v: unknown) => (typeof v === "boolean" ? v : !!you && r.role !== "visitor")
  return {
    role: r.role,
    you,
    onDiscover: r.on_discover === true,
    photosPublic: r.photos_public === true,
    currency: typeof r.currency === "string" && r.currency ? r.currency : "USD",
    on: {
      photos: on.photos === true,
      packing: on.packing === true,
      expenses: on.expenses === true,
      comments: on.comments === true,
    },
    photos: list(r.photos, (p) => ({
      id: String(p.id),
      url: String(p.url ?? ""),
      caption: (p.caption as string | null) ?? null,
      by: String(p.by ?? "someone"),
      day: typeof p.day === "number" ? p.day : null,
      width: typeof p.width === "number" ? p.width : null,
      height: typeof p.height === "number" ? p.height : null,
      canRemove: p.can_remove === true,
      canEdit: p.can_edit === true,
    })),
    packing: list(r.packing, (p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      quantity: Math.max(1, Math.round(num(p.quantity)) || 1),
      ticked: p.ticked === true,
      canRemove: p.can_remove === true,
    })),
    comments: list(r.comments, (c) => ({
      id: String(c.id),
      name: String(c.name ?? "someone"),
      text: String(c.text ?? ""),
      at: String(c.at ?? ""),
      edited: c.edited === true,
      canEdit: c.can_edit === true,
      canRemove: c.can_remove === true,
    })),
    expenses: list(r.expenses, (e) => ({
      id: String(e.id),
      title: String(e.title ?? "expense"),
      amount: num(e.amount),
      currency: typeof e.currency === "string" && e.currency ? e.currency : "USD",
      date: String(e.date ?? ""),
      category: String(e.category ?? "other"),
      paid_by: typeof e.paid_by === "string" ? e.paid_by : null,
      addedBy: typeof e.added_by === "string" && e.added_by ? e.added_by : null,
      canEdit: e.can_edit === true,
      splits: (Array.isArray(e.splits) ? e.splits : []).map((s: Record<string, unknown>) => ({
        user_id: String(s.user_id),
        amount: num(s.amount),
        paid: s.paid === true,
      })),
    })),
    payments: list(r.payments, (p) => ({
      id: String(p.id),
      from: String(p.from),
      to: String(p.to),
      amount: num(p.amount),
      at: String(p.at ?? ""),
      canUndo: p.can_undo === true,
    })),
    canAddExpense: r.can_add_expense === true,
    people: list(r.people, person),
    payers: list(r.payers, person),
    canPost: mayWrite(r.can_post),
    canWritePacking: mayWrite(r.can_write_packing),
  }
}

/** Who a section is for. Expenses and comments never leave the group. */
/**
 * Story 91: every section is for people on the plan. Group photos are never
 * in the public view (story 62's "show photos to everyone" is retired); the
 * public pictures are the cover photos the owner picks (story 66).
 */
export function sectionIsPublic(_section: ExtraSection, _onDiscover: boolean, _photosPublic = false): boolean {
  return false
}

export function visibilityLabel(section: ExtraSection, onDiscover: boolean, photosPublic = false): string {
  return sectionIsPublic(section, onDiscover, photosPublic) ? "public" : "group only"
}

/** The longer line in the picker. */
export function visibilityHint(section: ExtraSection, onDiscover: boolean, photosPublic = false): string {
  if (sectionIsPublic(section, onDiscover, photosPublic)) return "public. anyone who finds this can see photos."
  return "group only. people on the plan."
}

/** The sections this person gets a chip for, in a fixed order. */
export function shownSections(extras: TripExtras): ExtraSection[] {
  return SECTIONS.filter((s) => {
    if (!extras.on[s]) return false
    if (extras.role !== "visitor") return true
    return sectionIsPublic(s, extras.onDiscover, extras.photosPublic)
  })
}

/** One section is open at a time: the one picked, else the first. */
export function openSection(shown: ExtraSection[], picked: ExtraSection | null): ExtraSection | null {
  if (picked && shown.includes(picked)) return picked
  return shown[0] ?? null
}

export function sectionsOnText(extras: TripExtras): string {
  const n = SECTIONS.filter((s) => extras.on[s]).length
  return `${n} of ${SECTIONS.length} sections on`
}

const joinNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`

export function photosLine(photos: TripPhoto[]): string {
  if (photos.length === 0) return ""
  const names = [...new Set(photos.map((p) => p.by))]
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names
  return `${photos.length} ${photos.length === 1 ? "photo" : "photos"} from ${joinNames(shown)}`
}

export function packedLine(items: PackingItem[]): string {
  return `${items.filter((i) => i.ticked).length} of ${items.length} packed`
}

export function packingItemText(item: PackingItem): string {
  return item.quantity > 1 ? `${item.name} × ${item.quantity}` : item.name
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

/** "mar 12" from a plain date; no timezone shift. */
export function shortDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return ""
  return `${MONTHS[parseInt(m[2], 10) - 1] ?? ""} ${parseInt(m[3], 10)}`
}

export function timeAgo(at: string, now: Date = new Date()): string {
  const then = new Date(at)
  if (Number.isNaN(then.getTime())) return ""
  const mins = Math.floor((now.getTime() - then.getTime()) / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return `${MONTHS[then.getMonth()]} ${then.getDate()}`
}

// ── expenses ───────────────────────────────────────────────────────────

export const EXPENSE_CATEGORIES: { value: string; label: string }[] = [
  { value: "food", label: "food & dining" },
  { value: "accommodation", label: "accommodation" },
  { value: "transportation", label: "transportation" },
  { value: "activities", label: "activities" },
  { value: "shopping", label: "shopping" },
  { value: "other", label: "other" },
]

export function categoryLabel(value: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.value === value)?.label ?? (value || "other").toLowerCase()
}

/** "added by jo", when it wasn't the owner who added it. */
export function addedByLine(expense: TripExpense): string {
  return expense.addedBy ? `added by ${expense.addedBy}` : ""
}

/**
 * Who can be picked as having paid: everyone on the plan, you first, and
 * whoever this expense already names.
 */
export function payerOptions(extras: TripExtras, expense: TripExpense | null): ExpensePerson[] {
  const people = extras.people ?? []
  const all = [...(extras.payers ?? people.filter((p) => p.going))]
  const named = people.find((p) => p.id === expense?.paid_by)
  if (named && !all.some((p) => p.id === named.id)) all.push(named)
  return all.sort((a, b) => Number(b.id === extras.you) - Number(a.id === extras.you))
}

/**
 * Who can be in the split: people who are in with an account, anyone already
 * in it, and a guest with only a first name when they're the one who paid.
 */
export function splitOptions(extras: TripExtras, expense: TripExpense | null, paidBy: string): ExpensePerson[] {
  const people = (extras.people ?? []).filter(
    (p) => !p.guest && (p.going || p.id === expense?.paid_by || expense?.splits.some((s) => s.user_id === p.id)),
  )
  const payer = payerOptions(extras, expense).find((p) => p.id === paidBy)
  if (payer?.guest) people.push(payer)
  return people.sort((a, b) => Number(b.id === extras.you) - Number(a.id === extras.you))
}

export type SplitType = "equal" | "percentage" | "custom" | "shares"

export const SPLIT_TYPES: { value: SplitType; label: string; unit: string }[] = [
  { value: "equal", label: "split equally", unit: "" },
  { value: "percentage", label: "by percentage", unit: "percent" },
  { value: "custom", label: "exact amounts", unit: "amount" },
  { value: "shares", label: "by shares", unit: "shares" },
]

export function money(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount)
  } catch {
    return `$${amount.toFixed(2)}`
  }
}

const cents = (n: number) => Math.round(n * 100)

/**
 * Each person's share of an expense. Equal shares are cut in whole cents and
 * always add back up to the amount (the first people take the odd cents).
 */
export function buildSplits(
  amount: number,
  type: SplitType,
  ids: string[],
  values: Record<string, string> = {},
): { splits: { user_id: string; amount: number }[]; error: string } {
  if (!(amount > 0)) return { splits: [], error: "add an amount first." }
  if (ids.length === 0) return { splits: [], error: "pick at least one person." }
  const total = cents(amount)
  const val = (id: string, fallback: number) => {
    const n = parseFloat(values[id] ?? "")
    return Number.isFinite(n) && n >= 0 ? n : fallback
  }
  let parts: number[]
  if (type === "custom") {
    parts = ids.map((id) => cents(val(id, 0)))
    if (parts.reduce((a, b) => a + b, 0) !== total) {
      return { splits: [], error: `the amounts need to add up to ${money(amount)}.` }
    }
  } else {
    const weights =
      type === "equal" ? ids.map(() => 1) : type === "percentage" ? ids.map((id) => val(id, 0)) : ids.map((id) => val(id, 1))
    const sum = weights.reduce((a, b) => a + b, 0)
    if (type === "percentage" && Math.abs(sum - 100) > 0.01) {
      return { splits: [], error: "the percentages need to add up to 100." }
    }
    if (!(sum > 0)) return { splits: [], error: "give at least one person a share." }
    parts = weights.map((w) => Math.floor((total * w) / sum))
    let left = total - parts.reduce((a, b) => a + b, 0)
    for (let i = 0; left > 0; i = (i + 1) % parts.length) {
      if (weights[i] > 0) {
        parts[i] += 1
        left -= 1
      }
    }
  }
  return { splits: ids.map((id, i) => ({ user_id: id, amount: parts[i] / 100 })), error: "" }
}

/** A saved expense reads as an equal split when every share is within a cent. */
export function isEqualSplit(expense: TripExpense): boolean {
  if (expense.splits.length === 0) return true
  const amounts = expense.splits.map((s) => cents(s.amount))
  return Math.max(...amounts) - Math.min(...amounts) <= 1
}

export function splitLine(expense: TripExpense, people: ExpensePerson[]): string {
  const n = expense.splits.length
  if (n === 0) return "not split"
  const going = people.filter((p) => p.going).map((p) => p.id)
  const everyone = going.length === n && going.every((id) => expense.splits.some((s) => s.user_id === id))
  const ways = n === 1 ? "not split" : `split ${n} ways`
  return everyone && n > 1 ? `${ways} · everyone going` : ways
}

export function eachLine(expense: TripExpense): string {
  if (expense.splits.length < 2) return ""
  if (!isEqualSplit(expense)) return "uneven split"
  return `${money(expense.amount / expense.splits.length, expense.currency)} each`
}

export function personName(people: ExpensePerson[], id: string | null, you: string | null): string {
  if (id && id === you) return "you"
  return (people.find((p) => p.id === id)?.name ?? "someone")
}

export interface Debt {
  from: string
  to: string
  amount: number
}

/**
 * What each person is up or down, in cents. A share is owed to whoever paid
 * that expense unless it was already marked settled; a recorded payment moves
 * the two people back towards zero.
 */
export function netBalances(expenses: TripExpense[], payments: ExpensePayment[] = []): Map<string, number> {
  const net = new Map<string, number>()
  const add = (id: string, n: number) => net.set(id, (net.get(id) ?? 0) + n)
  for (const e of expenses) {
    if (!e.paid_by) continue
    for (const s of e.splits) {
      if (s.paid || s.user_id === e.paid_by) continue
      add(s.user_id, -cents(s.amount))
      add(e.paid_by, cents(s.amount))
    }
  }
  for (const p of payments) {
    add(p.from, cents(p.amount))
    add(p.to, -cents(p.amount))
  }
  return net
}

/**
 * The fewest payments that settle everything: whoever owes the most pays
 * whoever is owed the most, and so on. Never more than one fewer than the
 * number of people involved.
 */
export function settleUp(expenses: TripExpense[], payments: ExpensePayment[] = []): Debt[] {
  const net = netBalances(expenses, payments)
  const byAmount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0])
  const owes = [...net].filter(([, n]) => n < 0).map(([id, n]): [string, number] => [id, -n]).sort(byAmount)
  const owed = [...net].filter(([, n]) => n > 0).sort(byAmount)
  const debts: Debt[] = []
  let i = 0
  let j = 0
  while (i < owes.length && j < owed.length) {
    const amount = Math.min(owes[i][1], owed[j][1])
    if (amount > 0) debts.push({ from: owes[i][0], to: owed[j][0], amount: amount / 100 })
    owes[i][1] -= amount
    owed[j][1] -= amount
    if (owes[i][1] === 0) i += 1
    if (owed[j][1] === 0) j += 1
  }
  return debts
}

export function debtText(debt: Debt, people: ExpensePerson[], you: string | null): string {
  if (debt.from === you) return `you owe ${personName(people, debt.to, null)}`
  if (debt.to === you) return `${personName(people, debt.from, null)} owes you`
  return `${personName(people, debt.from, null)} owes ${personName(people, debt.to, null)}`
}

export function paymentText(payment: ExpensePayment, people: ExpensePerson[], you: string | null): string {
  if (payment.from === you) return `you paid ${personName(people, payment.to, null)}`
  if (payment.to === you) return `${personName(people, payment.from, null)} paid you`
  return `${personName(people, payment.from, null)} paid ${personName(people, payment.to, null)}`
}

export interface MyBalance {
  total: number
  paid: number
  share: number
  /** Positive: owed to you. Negative: you owe. Only what is not settled yet. */
  net: number
}

export function myBalance(expenses: TripExpense[], you: string | null, payments: ExpensePayment[] = []): MyBalance {
  const total = expenses.reduce((n, e) => n + cents(e.amount), 0)
  const paid = expenses.filter((e) => e.paid_by === you).reduce((n, e) => n + cents(e.amount), 0)
  const share = expenses.reduce((n, e) => n + cents(e.splits.find((s) => s.user_id === you)?.amount ?? 0), 0)
  const net = you ? (netBalances(expenses, payments).get(you) ?? 0) : 0
  return { total: total / 100, paid: paid / 100, share: share / 100, net: net / 100 }
}

export function balanceHeadline(balance: MyBalance, currency: string): string {
  if (balance.net > 0) return `you are owed ${money(balance.net, currency)}`
  if (balance.net < 0) return `you owe ${money(-balance.net, currency)}`
  return "you’re settled up"
}

export const NOTHING_SPLIT = "nothing has been split yet"
export const NOT_SPLIT_WITH_YOU = "none of this is split with you"

/** Someone paid it and at least one person has a share of it. */
const hasShares = (e: TripExpense) => !!e.paid_by && e.splits.length > 0

/** They have a share, paid something that was shared out, or paid someone back. */
export function isInASplit(expenses: TripExpense[], payments: ExpensePayment[], id: string | null): boolean {
  if (!id) return false
  return (
    expenses.some((e) => hasShares(e) && (e.paid_by === id || e.splits.some((s) => s.user_id === id))) ||
    payments.some((p) => p.from === id || p.to === id)
  )
}

/** "2 expenses aren’t split yet." Empty when every expense has been split. */
export function unsplitNote(expenses: TripExpense[]): string {
  const n = expenses.filter((e) => !hasShares(e)).length
  if (n === 0) return ""
  return n === 1 ? "1 expense isn’t split yet." : `${n} expenses aren’t split yet.`
}

/**
 * Has this person said "i'm in"? The owner has. Someone with an account is in
 * when the trip counts them as going; a guest with no account by the answer
 * they gave on this device. A maybe is not in.
 */
export function viewerIsIn(extras: TripExtras, answer: string | null): boolean {
  if (extras.role === "owner") return true
  if (extras.role !== "group") return false
  if (extras.you) return (extras.people ?? []).some((p) => p.id === extras.you && p.going)
  return answer === "going"
}

export interface BalanceLine {
  headline: string
  detail: string
}

/**
 * The "your balance" card, or null when this person gets no balance line.
 * "settled up" is only ever said to someone who is in a split and whose
 * balance is zero. Someone who has not said "i'm in" sees nothing, unless
 * they are already in a split: hiding what they owe would be its own lie.
 */
export function balanceLine(
  expenses: TripExpense[],
  payments: ExpensePayment[],
  you: string | null,
  isIn: boolean,
  currency: string,
): BalanceLine | null {
  const inSplit = isInASplit(expenses, payments, you)
  if (!isIn && !inSplit) return null
  if (expenses.length === 0) return { headline: "no expenses yet", detail: "" }
  const b = myBalance(expenses, you, payments)
  const total = `total ${money(b.total, currency)}`
  if (!expenses.some(hasShares)) {
    return { headline: NOTHING_SPLIT, detail: `${total}. nobody owes anything until it is split.` }
  }
  const unsplit = unsplitNote(expenses)
  if (!inSplit) {
    const why = you ? "" : " splits are for people with an account."
    return { headline: NOT_SPLIT_WITH_YOU, detail: `${total}.${why}${unsplit ? ` ${unsplit}` : ""}` }
  }
  return {
    headline: balanceHeadline(b, currency),
    detail: `${total} · you paid ${money(b.paid, currency)} · your share ${money(b.share, currency)}${unsplit ? `. ${unsplit}` : ""}`,
  }
}

/** What "to settle up" says when no payment is due. Null when some are. */
export function settleLine(expenses: TripExpense[], payments: ExpensePayment[]): string | null {
  if (expenses.length === 0) return "no expenses yet."
  if (!expenses.some(hasShares)) return `${NOTHING_SPLIT}, so there is nothing to settle.`
  if (settleUp(expenses, payments).length > 0) return null
  const unsplit = unsplitNote(expenses)
  return unsplit ? `everyone’s settled up on what has been split. ${unsplit}` : "everyone’s settled up."
}

export interface PersonBalance {
  id: string
  name: string
  detail: string
  /** "+$231.00", "-$21.00", "settled" or "not in a split". */
  net: string
}

/** One line per person who is in or is named on an expense. */
export function everyoneBalances(
  expenses: TripExpense[],
  payments: ExpensePayment[],
  people: ExpensePerson[],
  you: string | null,
  currency: string,
): PersonBalance[] {
  return [...people]
    .sort((a, b) => Number(b.id === you) - Number(a.id === you))
    .map((p) => {
      const b = myBalance(expenses, p.id, payments)
      return {
        id: p.id,
        name: `${p.name}${p.id === you ? " (you)" : ""}`,
        detail: `paid ${money(b.paid, currency)} · share ${money(b.share, currency)}`,
        net: b.net > 0 ? `+${money(b.net, currency)}` : b.net < 0 ? `-${money(-b.net, currency)}` : isInASplit(expenses, payments, p.id) ? "settled" : "not in a split",
      }
    })
}

export function categoryTotals(expenses: TripExpense[]): { value: string; label: string; total: number; percent: number }[] {
  const total = expenses.reduce((n, e) => n + e.amount, 0)
  const by = new Map<string, number>()
  for (const e of expenses) by.set(e.category, (by.get(e.category) ?? 0) + e.amount)
  return [...by.entries()]
    .map(([value, sum]) => ({
      value,
      label: categoryLabel(value),
      total: sum,
      percent: total > 0 ? Math.round((sum / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total)
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

export function expensesCsv(expenses: TripExpense[], people: ExpensePerson[]): string {
  const rows = [
    ["date", "description", "category", "paid by", "amount", "currency"],
    ...expenses.map((e) => [
      e.date,
      e.title,
      categoryLabel(e.category),
      people.find((p) => p.id === e.paid_by)?.name ?? "unknown",
      e.amount.toFixed(2),
      e.currency,
    ]),
  ]
  return rows.map((row) => row.map(csvCell).join(",")).join("\n")
}

export const NOTHING_SPLIT_WITH_YOU = "nothing has been split with you yet"

/**
 * Story 73: the one line about money a guest sees. Their share of everything
 * split so far, whoever paid it and whatever has been paid back since, or
 * that nothing has been split with them yet. Null for someone who has not
 * said "i'm in": they see no money at all. Someone who already has a share
 * (and has since left) is still told it.
 */
export function guestShareLine(
  expenses: TripExpense[],
  you: string | null,
  isIn: boolean,
  currency: string,
): string | null {
  const share = you
    ? expenses.reduce((n, e) => n + (e.paid_by ? cents(e.splits.find((s) => s.user_id === you)?.amount ?? 0) : 0), 0)
    : 0
  if (!isIn && share === 0) return null
  return share > 0 ? `your share so far: ${money(share / 100, currency)}` : NOTHING_SPLIT_WITH_YOU
}
