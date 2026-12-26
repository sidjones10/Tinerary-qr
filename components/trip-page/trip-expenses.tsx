"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { Check, Download, Plus } from "lucide-react"
import {
  EXPENSE_CATEGORIES,
  addedByLine,
  payerOptions,
  splitOptions,
  SPLIT_TYPES,
  balanceLine,
  guestShareLine,
  settleLine,
  viewerIsIn,
  buildSplits,
  categoryLabel,
  categoryTotals,
  debtText,
  eachLine,
  expensesCsv,
  isEqualSplit,
  money,
  paymentText,
  settleUp,
  everyoneBalances,
  personName,
  shortDate,
  splitLine,
  type Debt,
  type SplitType,
  type TripExpense,
  type TripExtras,
} from "@/lib/trip-extras"
import { markPaid, removeExpense, saveExpense, undoPaid } from "@/lib/trip-extras-data"
import { RemoveButton } from "./remove-button"
import { EXTRAS_DASHED, EXTRAS_ERROR, EXTRAS_FOCUS, EXTRAS_PILL } from "./extras-styles"

const FORM_FIELD = `h-12 w-full min-w-0 rounded-full border-2 border-brand-ink bg-white px-4 text-base text-brand-ink ${EXTRAS_FOCUS}`
const LABEL = "text-sm font-semibold"
const UNDERLINE = `inline-flex min-h-[44px] items-center text-sm font-semibold underline underline-offset-[3px] ${EXTRAS_FOCUS}`

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function ExpenseForm({
  tripId,
  tripTitle,
  extras,
  expense,
  onClose,
  onSaved,
}: {
  tripId: string
  tripTitle: string
  extras: TripExtras
  expense: TripExpense | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const id = useId()
  const you = extras.you
  const payers = payerOptions(extras, expense)
  const startType: SplitType = expense && !isEqualSplit(expense) ? "custom" : "equal"
  const [title, setTitle] = useState(expense?.title ?? "")
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "")
  const [date, setDate] = useState(expense?.date || today())
  const [category, setCategory] = useState(expense?.category ?? "food")
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? you ?? payers[0]?.id ?? "")
  const people = splitOptions(extras, expense, paidBy)
  const [type, setType] = useState<SplitType>(startType)
  const [among, setAmong] = useState<string[]>(
    expense ? expense.splits.map((s) => s.user_id) : people.filter((p) => p.going).map((p) => p.id),
  )
  const [values, setValues] = useState<Record<string, string>>(
    expense && startType === "custom" ? Object.fromEntries(expense.splits.map((s) => [s.user_id, String(s.amount)])) : {},
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [confirming, setConfirming] = useState(false)
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => {
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    document.addEventListener("keydown", onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  // A guest with only a first name is in the split when they paid, and only then.
  const pickPayer = (next: string) => {
    const isGuest = (who: string) => payers.some((p) => p.id === who && p.guest)
    setAmong((list) => [...list.filter((x) => !isGuest(x)), ...(isGuest(next) ? [next] : [])])
    setPaidBy(next)
  }

  const total = parseFloat(amount)
  const ordered = people.filter((p) => among.includes(p.id)).map((p) => p.id)
  const built = buildSplits(total, type, ordered, values)
  const unit = SPLIT_TYPES.find((t) => t.value === type)?.unit ?? ""
  const summary =
    ordered.length === 0
      ? "nobody picked"
      : type === "equal" && total > 0
        ? `${ordered.length} ${ordered.length === 1 ? "person" : "people"} · ${money(total / ordered.length, extras.currency)} each`
        : `${ordered.length} ${ordered.length === 1 ? "person" : "people"}`

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!title.trim()) return setError("add a description.")
    if (!(total > 0)) return setError("add an amount above zero.")
    if (!paidBy) return setError("pick who paid.")
    if (built.error) return setError(built.error)
    setBusy(true)
    setError("")
    try {
      await saveExpense(tripId, {
        id: expense?.id ?? null,
        title: title.trim(),
        amount: Math.round(total * 100) / 100,
        date,
        category,
        paidBy,
        splits: built.splits,
      })
      await onSaved()
      onClose()
    } catch {
      setError("that didn’t save. check your connection and try again.")
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!expense || busy) return
    setBusy(true)
    setError("")
    try {
      await removeExpense(expense.id)
      await onSaved()
      onClose()
    } catch {
      setError("that didn’t remove. try again.")
      setBusy(false)
    }
  }

  const heading = expense ? "edit expense" : "add expense"

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[rgba(31,20,32,0.45)] lg:items-center lg:p-6">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-h`}
        onSubmit={submit}
        className="brand-page flex w-full flex-col bg-white lowercase lg:max-h-full lg:max-w-[520px] lg:rounded-3xl lg:border-2 lg:border-brand-ink lg:shadow-[6px_6px_0_var(--brand-ink)]"
      >
        <div className="flex items-start justify-between gap-3 border-b-[1.5px] border-brand-line px-5 py-3">
          <div className="min-w-0">
            <h2 id={`${id}-h`} className="font-display text-2xl font-bold leading-7">
              {heading}
            </h2>
            <p className="truncate text-sm leading-5 text-brand-muted">
              <span className="normal-case">{tripTitle}</span> · group only
            </p>
          </div>
          <button type="button" onClick={onClose} className={UNDERLINE}>
            cancel
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-title`} className={LABEL}>
              description
            </label>
            <input
              ref={first}
              id={`${id}-title`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="karaoke room"
              className={`${FORM_FIELD} normal-case placeholder:lowercase placeholder:text-brand-muted`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${id}-amount`} className={LABEL}>
                amount, in {extras.currency === "USD" ? "dollars" : extras.currency.toLowerCase()}
              </label>
              <input
                id={`${id}-amount`}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={`${FORM_FIELD} placeholder:text-brand-muted`}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${id}-date`} className={LABEL}>
                date
              </label>
              <input
                id={`${id}-date`}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${FORM_FIELD} px-3`}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-cat`} className={LABEL}>
              category
            </label>
            <select id={`${id}-cat`} value={category} onChange={(e) => setCategory(e.target.value)} className={FORM_FIELD}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-paid`} className={LABEL}>
              paid by
            </label>
            <select id={`${id}-paid`} value={paidBy} onChange={(e) => pickPayer(e.target.value)} className={FORM_FIELD}>
              {payers.map((p) => (
                <option key={p.id} value={p.id} className="as-typed">
                  {p.name}
                  {p.id === you ? " (you)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-type`} className={LABEL}>
              split type
            </label>
            <select
              id={`${id}-type`}
              value={type}
              onChange={(e) => {
                setType(e.target.value as SplitType)
                setValues({})
              }}
              className={FORM_FIELD}
            >
              {SPLIT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <legend className={`${LABEL} float-left`}>split among who’s going</legend>
              <button
                type="button"
                className={UNDERLINE}
                onClick={() => setAmong(among.length > 0 ? [] : people.map((p) => p.id))}
              >
                {among.length > 0 ? "deselect all" : "select all"}
              </button>
            </div>
            <ul className="rounded-[18px] border-[1.5px] border-brand-line px-4">
              {people.map((p) => {
                const on = among.includes(p.id)
                return (
                  <li key={p.id} className="flex min-h-[48px] items-center gap-3">
                    <label className="flex min-h-[48px] min-w-0 flex-1 cursor-pointer items-center gap-3 text-[15px] font-medium">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          setAmong((list) => (e.target.checked ? [...list, p.id] : list.filter((x) => x !== p.id)))
                        }
                        className={`h-5 w-5 shrink-0 accent-[color:var(--brand-ink)] ${EXTRAS_FOCUS}`}
                      />
                      <span className="as-typed min-w-0 truncate">{p.name}</span>
                      {p.id === paidBy && (
                        <span className="rounded-full bg-brand-tint px-2 text-xs font-bold leading-5">payer</span>
                      )}
                    </label>
                    {on && type !== "equal" && (
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step={type === "custom" ? "0.01" : "1"}
                        aria-label={`${unit} for ${p.name}`}
                        placeholder={unit}
                        value={values[p.id] ?? ""}
                        onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                        className={`h-11 w-24 shrink-0 rounded-full border-2 border-brand-ink bg-white px-3 text-base placeholder:text-brand-muted ${EXTRAS_FOCUS}`}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
            <p className="text-sm font-bold">{summary}</p>
            <p className="text-[13px] leading-[18px] text-brand-muted">
              only people who are in can be in a split. maybes can see expenses but aren’t charged.
            </p>
          </fieldset>

          {expense &&
            (confirming ? (
              <div className="flex flex-col gap-2 rounded-[18px] border-[1.5px] border-brand-line p-3">
                <p className="text-sm font-semibold">remove this expense? it comes off everyone’s balance.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void remove()} className={EXTRAS_PILL}>
                    yes, remove it
                  </button>
                  <button type="button" onClick={() => setConfirming(false)} className={EXTRAS_PILL}>
                    keep it
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className={`${UNDERLINE} self-start`}>
                remove expense
              </button>
            ))}

          {error && (
            <p role="alert" className={EXTRAS_ERROR}>
              {error}
            </p>
          )}
        </div>

        <div className="flex gap-2 border-t-[1.5px] border-brand-ink px-5 py-3">
          <button type="button" onClick={onClose} className={`${EXTRAS_PILL} min-h-[52px] px-5`}>
            cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`bg-brand inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full px-5 font-display text-lg font-bold transition hover:brightness-95 disabled:opacity-60 ${EXTRAS_FOCUS}`}
          >
            {!expense && <Plus className="h-5 w-5" aria-hidden="true" />}
            {busy ? "saving…" : expense ? "save changes" : "add expense"}
          </button>
        </div>
      </form>
    </div>
  )
}

function SettleRow({
  debt,
  extras,
  onPaid,
}: {
  debt: Debt
  extras: TripExtras
  onPaid: (debt: Debt) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  // You mark your own share paid; nobody marks yours.
  const mine = !!extras.you && debt.from === extras.you
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-brand-line py-2">
      <div className="min-w-0">
        <p className="as-typed text-sm font-semibold">{debtText(debt, extras.people ?? [], extras.you)}</p>
        <p className="font-display text-lg font-bold leading-6">{money(debt.amount, extras.currency)}</p>
      </div>
      {mine && (
        <button
          type="button"
          disabled={busy}
          className={EXTRAS_PILL}
          onClick={async () => {
            setBusy(true)
            await onPaid(debt)
            setBusy(false)
          }}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          {busy ? "saving…" : "mark as paid"}
        </button>
      )}
    </li>
  )
}

/** The expenses section: what was spent, who paid, and who still owes whom. */
export function TripExpenses({
  tripId,
  tripTitle,
  extras,
  answer = null,
  reload,
}: {
  tripId: string
  tripTitle: string
  extras: TripExtras
  /** The answer this person gave on the plan, if any. */
  answer?: string | null
  reload: () => Promise<void>
}) {
  const expenses = extras.expenses ?? []
  const people = extras.people ?? []
  const payments = extras.payments ?? []
  const canAdd = extras.canAddExpense
  const [tab, setTab] = useState<"expenses" | "balances">("expenses")
  const [editing, setEditing] = useState<TripExpense | "new" | null>(null)
  const [error, setError] = useState("")

  // No money line at all for someone who has not said "i'm in". The owner gets
  // the full balance; everyone else one plain line about their share.
  const isIn = viewerIsIn(extras, answer)
  const isOwner = extras.role === "owner"
  const mine = isOwner ? balanceLine(expenses, payments, extras.you, isIn, extras.currency) : null
  const share = isOwner ? null : guestShareLine(expenses, extras.you, isIn, extras.currency)
  const hasLine = !!(mine || share)
  const debts = settleUp(expenses, payments)
  const nothingDue = settleLine(expenses, payments)
  const shownTab = hasLine ? tab : "expenses"

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([expensesCsv(expenses, people)], { type: "text/csv" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `expenses-${tripId}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const paid = async (debt: Debt) => {
    setError("")
    try {
      await markPaid(tripId, debt.from, debt.to, debt.amount)
      await reload()
    } catch {
      setError("that didn’t save. try again.")
    }
  }

  const addButton = canAdd && (
    <button type="button" onClick={() => setEditing("new")} className={EXTRAS_PILL}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      add expense
    </button>
  )

  // Someone with only a first name can't add one, but can be named as having paid.
  const askSomeone = extras.role === "group" && !extras.you && (
    <p className="text-[13px] leading-[18px] text-brand-muted">
      paid for something? anyone here with an account can add it and say you paid.
    </p>
  )

  const form = editing && (
    <ExpenseForm
      tripId={tripId}
      tripTitle={tripTitle}
      extras={extras}
      expense={editing === "new" ? null : editing}
      onClose={() => setEditing(null)}
      onSaved={reload}
    />
  )

  const shareCard = share && (
    <p
      data-testid="your-share"
      className="rounded-[18px] bg-brand-ink px-4 py-3 font-display text-xl font-bold leading-7 text-white"
    >
      {share}
    </p>
  )

  if (expenses.length === 0) {
    return (
      <>
        {shareCard}
        <div className={EXTRAS_DASHED}>
          <p className="font-display text-lg font-bold leading-6">no expenses yet</p>
          <p className="text-sm leading-5 text-brand-muted">
            {canAdd
              ? "add one and it splits between everyone going. maybes can look but aren’t charged."
              : "nothing has been added. it shows here when it is."}
          </p>
          {addButton && <div className="mt-1.5">{addButton}</div>}
        </div>
        {askSomeone}
        {form}
      </>
    )
  }

  return (
    <>
      {mine && (
        <div className="flex flex-col gap-0.5 rounded-[18px] bg-brand-ink px-4 py-3 text-white">
          <p className="text-[13px] font-semibold">your balance</p>
          <p className="font-display text-2xl font-bold leading-8">{mine.headline}</p>
          {mine.detail && <p className="text-[13px] leading-[18px]">{mine.detail}</p>}
        </div>
      )}

      {shareCard}

      {hasLine && (
        <div className="grid grid-cols-2 gap-2">
          {(["expenses", "balances"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-full border-2 border-brand-ink px-4 text-sm font-semibold transition ${tab === t ? "bg-brand" : "bg-white hover:bg-brand-tint"} ${EXTRAS_FOCUS}`}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {shownTab === "expenses" ? (
        <>
          <ul className="flex flex-col" aria-label="expenses">
            {expenses.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 border-b-[1.5px] border-brand-line py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 break-words text-[15px] font-bold normal-case">{e.title}</p>
                  <p className="shrink-0 font-display text-base font-bold">{money(e.amount, e.currency)}</p>
                </div>
                <div className="flex items-start justify-between gap-3 text-[13px] leading-[18px] text-brand-muted">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="rounded-full bg-brand-tint px-2 text-xs font-bold leading-5 text-brand-ink">
                      {categoryLabel(e.category)}
                    </span>
                    <span className="as-typed">
                      paid by {personName(people, e.paid_by, extras.you)}
                      {shortDate(e.date) ? ` · ${shortDate(e.date)}` : ""}
                    </span>
                  </p>
                  <p className="shrink-0">{eachLine(e)}</p>
                </div>
                <div className="flex items-center justify-between gap-3 text-[13px] leading-[18px] text-brand-muted">
                  <p className="as-typed min-w-0 break-words">{[splitLine(e, people), addedByLine(e)].filter(Boolean).join(" · ")}</p>
                  {e.canEdit && (
                    <span className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 text-brand-ink">
                      <button
                        type="button"
                        onClick={() => setEditing(e)}
                        aria-label={`edit ${e.title}`}
                        className={`${UNDERLINE} text-[13px]`}
                      >
                        edit
                      </button>
                      <RemoveButton
                        what={e.title}
                        onRemove={async () => {
                          await removeExpense(e.id)
                          await reload()
                        }}
                      />
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {addButton}
            <button type="button" onClick={exportCsv} className={EXTRAS_PILL}>
              <Download className="h-4 w-4" aria-hidden="true" />
              export csv
            </button>
          </div>
          {askSomeone}
        </>
      ) : (
        <>
          <h4 className="font-display text-base font-bold">to settle up</h4>
          {nothingDue ? (
            <p className="text-sm leading-5 text-brand-muted">{nothingDue}</p>
          ) : (
            <ul className="flex flex-col" aria-label="to settle up">
              {debts.map((d) => (
                <SettleRow key={`${d.from}-${d.to}`} debt={d} extras={extras} onPaid={paid} />
              ))}
            </ul>
          )}
          <p className="text-[13px] leading-[18px] text-brand-muted">
            the fewest payments that settle everything. “mark as paid” only records that you settled up outside
            tinerary; only the person who owes can mark it. tinerary never moves money.
          </p>

          {payments.length > 0 && (
            <>
              <h4 className="mt-1 font-display text-base font-bold">marked as paid</h4>
              <ul className="flex flex-col" aria-label="marked as paid">
                {payments.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-x-3 border-b-[1.5px] border-brand-line py-1 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="as-typed font-semibold">{paymentText(p, people, extras.you)}</span>{" "}
                      {money(p.amount, extras.currency)}
                    </span>
                    {p.canUndo && (
                      <button
                        type="button"
                        aria-label={`undo ${paymentText(p, people, extras.you)} ${money(p.amount, extras.currency)}`}
                        className={`${UNDERLINE} text-[13px]`}
                        onClick={async () => {
                          setError("")
                          try {
                            await undoPaid(p.id)
                            await reload()
                          } catch {
                            setError("that didn’t save. try again.")
                          }
                        }}
                      >
                        undo
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h4 className="mt-1 font-display text-base font-bold">everyone going</h4>
          <ul className="flex flex-col" aria-label="everyone going">
            {everyoneBalances(expenses, payments, people, extras.you, extras.currency).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 border-b-[1.5px] border-brand-line py-2">
                <div className="min-w-0">
                  <p className="as-typed text-sm font-semibold">{p.name}</p>
                  <p className="text-[13px] leading-[18px] text-brand-muted">{p.detail}</p>
                </div>
                <p className="shrink-0 text-sm font-bold">{p.net}</p>
              </li>
            ))}
          </ul>

          <h4 className="mt-1 font-display text-base font-bold">by category</h4>
          <ul className="flex flex-col gap-2.5" aria-label="by category">
            {categoryTotals(expenses).map((c) => (
              <li key={c.value} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm font-semibold">
                  <span>{c.label}</span>
                  <span>{money(c.total, extras.currency)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-brand-tint" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand-ink" style={{ width: `${c.percent}%` }} />
                </div>
                <p className="text-[13px] leading-[18px] text-brand-muted">{c.percent}% of total</p>
              </li>
            ))}
          </ul>
        </>
      )}

      {error && (
        <p role="alert" className={EXTRAS_ERROR}>
          {error}
        </p>
      )}
      {form}
    </>
  )
}
