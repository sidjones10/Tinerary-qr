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
}

export interface PackingItem {
  id: string
  name: string
  quantity: number
  ticked: boolean
}

export interface TripComment {
  id: string
  name: string
  text: string
  at: string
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
  splits: ExpenseSplit[]
}

export interface ExpensePerson {
  id: string
  name: string
  /** In, with an account. Only these people can be put in a new split. */
  going: boolean
}

export interface TripExtras {
  role: ExtrasRole
  you: string | null
  /** The trip is public and set to show on discover. */
  onDiscover: boolean
  currency: string
  on: Record<ExtraSection, boolean>
  photos?: TripPhoto[]
  packing?: PackingItem[]
  comments?: TripComment[]
  expenses?: TripExpense[]
  people?: ExpensePerson[]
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
  return {
    role: r.role,
    you: typeof r.you === "string" ? r.you : null,
    onDiscover: r.on_discover === true,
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
    })),
    packing: list(r.packing, (p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      quantity: Math.max(1, Math.round(num(p.quantity)) || 1),
      ticked: p.ticked === true,
    })),
    comments: list(r.comments, (c) => ({
      id: String(c.id),
      name: String(c.name ?? "someone"),
      text: String(c.text ?? ""),
      at: String(c.at ?? ""),
    })),
    expenses: list(r.expenses, (e) => ({
      id: String(e.id),
      title: String(e.title ?? "expense"),
      amount: num(e.amount),
      currency: typeof e.currency === "string" && e.currency ? e.currency : "USD",
      date: String(e.date ?? ""),
      category: String(e.category ?? "other"),
      paid_by: typeof e.paid_by === "string" ? e.paid_by : null,
      splits: (Array.isArray(e.splits) ? e.splits : []).map((s: Record<string, unknown>) => ({
        user_id: String(s.user_id),
        amount: num(s.amount),
        paid: s.paid === true,
      })),
    })),
    people: list(r.people, (p) => ({ id: String(p.id), name: String(p.name ?? "someone"), going: p.going === true })),
  }
}

/** Who a section is for. Expenses and comments never leave the group. */
export function sectionIsPublic(section: ExtraSection, onDiscover: boolean): boolean {
  return onDiscover && (section === "photos" || section === "packing")
}

export function visibilityLabel(section: ExtraSection, onDiscover: boolean): string {
  return sectionIsPublic(section, onDiscover) ? "public" : "group only"
}

/** The longer line in the picker. */
export function visibilityHint(section: ExtraSection, onDiscover: boolean): string {
  if (sectionIsPublic(section, onDiscover)) return "public. this is on discover, so anyone can see it."
  if (section === "photos" || section === "packing") return "group only. it goes public if you show this on discover."
  return "group only. people who are in or a maybe."
}

/** The sections this person gets a chip for, in a fixed order. */
export function shownSections(extras: TripExtras): ExtraSection[] {
  return SECTIONS.filter((s) => {
    if (!extras.on[s]) return false
    if (extras.role !== "visitor") return true
    return sectionIsPublic(s, extras.onDiscover)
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
  const names = [...new Set(photos.map((p) => p.by.toLowerCase()))]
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
  return (people.find((p) => p.id === id)?.name ?? "someone").toLowerCase()
}

export interface Debt {
  from: string
  to: string
  amount: number
}

/**
 * Who still owes whom. A share is owed to whoever paid that expense until it
 * is marked paid; two people who owe each other are netted into one line.
 */
export function pairDebts(expenses: TripExpense[]): Debt[] {
  const owed = new Map<string, number>()
  for (const e of expenses) {
    if (!e.paid_by) continue
    for (const s of e.splits) {
      if (s.paid || s.user_id === e.paid_by) continue
      const [a, b] = s.user_id < e.paid_by ? [s.user_id, e.paid_by] : [e.paid_by, s.user_id]
      const sign = s.user_id === a ? 1 : -1 // positive: a owes b
      owed.set(`${a}|${b}`, (owed.get(`${a}|${b}`) ?? 0) + sign * cents(s.amount))
    }
  }
  const debts: Debt[] = []
  for (const [key, value] of owed) {
    const [a, b] = key.split("|")
    if (value > 0) debts.push({ from: a, to: b, amount: value / 100 })
    else if (value < 0) debts.push({ from: b, to: a, amount: -value / 100 })
  }
  return debts.sort((x, y) => y.amount - x.amount)
}

export function debtText(debt: Debt, people: ExpensePerson[], you: string | null): string {
  if (debt.from === you) return `you owe ${personName(people, debt.to, null)}`
  if (debt.to === you) return `${personName(people, debt.from, null)} owes you`
  return `${personName(people, debt.from, null)} owes ${personName(people, debt.to, null)}`
}

export interface MyBalance {
  total: number
  paid: number
  share: number
  /** Positive: owed to you. Negative: you owe. Only what is not settled yet. */
  net: number
}

export function myBalance(expenses: TripExpense[], you: string | null): MyBalance {
  const total = expenses.reduce((n, e) => n + cents(e.amount), 0)
  const paid = expenses.filter((e) => e.paid_by === you).reduce((n, e) => n + cents(e.amount), 0)
  const share = expenses.reduce((n, e) => n + cents(e.splits.find((s) => s.user_id === you)?.amount ?? 0), 0)
  const net = pairDebts(expenses).reduce(
    (n, d) => n + (d.to === you ? cents(d.amount) : d.from === you ? -cents(d.amount) : 0),
    0,
  )
  return { total: total / 100, paid: paid / 100, share: share / 100, net: net / 100 }
}

export function balanceHeadline(balance: MyBalance, currency: string): string {
  if (balance.net > 0) return `you are owed ${money(balance.net, currency)}`
  if (balance.net < 0) return `you owe ${money(-balance.net, currency)}`
  return "you’re settled up"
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
