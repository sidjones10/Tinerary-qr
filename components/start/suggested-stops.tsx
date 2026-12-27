"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useAuth } from "@/providers/auth-provider"
import type { DiscoverCardData } from "@/lib/discover"
import type { PlanDay, PlanDraft } from "@/lib/start-flow"
import {
  addedText,
  addSuggested,
  becauseText,
  FIRST_PLAN_BODY,
  firstPlanTitle,
  fromText,
  isFirstPlan,
  isWide,
  plansForPlace,
  suggestStops,
  suggestTitle,
  SUGGESTIONS_PER_PAGE,
  threeFrom,
  type SuggestedStop,
  type SuggestedStopRow,
} from "@/lib/stop-suggestions"
import { fetchPublicPlans, fetchSuggestedStops, logSuggestedStops, rememberSuggestionsHidden, suggestionsHidden } from "@/lib/stop-suggestions-data"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
/** The place is read once typing pauses. */
const TYPING_MS = 800
/** A plan that goes private stops being suggested within a minute, on a page left open too. */
const RECHECK_MS = 45_000

/**
 * Story 116: under the stops, what other people put in their public plans for
 * the same place. Shown once the plan has a place; nothing is shown while it
 * loads, if it can't be read, or when every stop is already in the plan.
 */
export function SuggestedStops({
  draft,
  planId,
  onAdd,
}: {
  draft: Pick<PlanDraft, "kind" | "date" | "place" | "days">
  /** The plan being edited, once it is made. */
  planId: string | null
  onAdd: (days: PlanDay[]) => void
}) {
  const { user, isLoading } = useAuth()
  const [place, setPlace] = useState(draft.place)
  const [plans, setPlans] = useState<{ cards: DiscoverCardData[]; all: boolean } | null>(null)
  const [found, setFound] = useState<{ ids: string; rows: SuggestedStopRow[] } | null>(null)
  const [hidden, setHidden] = useState(false)
  const [start, setStart] = useState(0)
  const [message, setMessage] = useState("")
  const [turns, setTurns] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const logged = useRef(false)
  const userId = user?.id ?? null

  useEffect(() => {
    const timer = setTimeout(() => setPlace(draft.place), TYPING_MS)
    return () => clearTimeout(timer)
  }, [draft.place])

  useEffect(() => {
    if (!isLoading) setHidden(suggestionsHidden(user))
  }, [isLoading, userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const hasPlace = place.trim() !== ""
  useEffect(() => {
    if (!hasPlace || plans) return
    let cancelled = false
    fetchPublicPlans()
      .then((read) => !cancelled && setPlans(read))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [hasPlace, plans])

  const sources = useMemo(() => (plans && !isLoading ? plansForPlace(plans.cards, place, { userId, planId }) : []), [plans, isLoading, place, userId, planId])
  const wide = useMemo(() => !!plans && isWide(plans.cards, place), [plans, place])
  const ids = sources.map((plan) => plan.id).join()

  useEffect(() => {
    setStart(0)
    setMessage("")
    if (!ids) return
    let cancelled = false
    const read = () =>
      fetchSuggestedStops(ids.split(","))
        .then((rows) => {
          if (cancelled) return
          // A recheck takes away and brings back stops; it doesn't reorder the ones being read.
          setFound((was) => {
            const scores = new Map(was?.ids === ids ? was.rows.map((row) => [`${row.plan_id} ${row.title}`, row.score]) : [])
            return { ids, rows: rows.map((row) => ({ ...row, score: scores.get(`${row.plan_id} ${row.title}`) ?? row.score })) }
          })
        })
        .catch(() => {})
    const recheck = () => {
      if (document.visibilityState === "visible") read()
    }
    read()
    const timer = setInterval(recheck, RECHECK_MS)
    document.addEventListener("visibilitychange", recheck)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", recheck)
    }
  }, [ids])

  const { kind, date, days } = draft
  const stops = useMemo(() => (found && found.ids === ids ? suggestStops(sources, found.rows, { kind, date, days }, wide) : []), [found, ids, sources, kind, date, days, wide])
  const open = stops.length > 0 && !hidden

  useEffect(() => {
    if (!open || logged.current) return
    logged.current = true
    logSuggestedStops("shown")
  }, [open])

  const add = (stop: SuggestedStop, index: number) => {
    onAdd(addSuggested(days, stop))
    // One fewer before the first shown: step back, so the other two stay put.
    if (stops.indexOf(stop) < start % stops.length) setStart((start % stops.length) - 1)
    else setStart(start % stops.length)
    setMessage(addedText(stop, kind === "trip"))
    logSuggestedStops("added", stop.from.id)
    // The row is gone: the next one's button takes its place under the finger.
    requestAnimationFrame(() => {
      const buttons = list.current?.querySelectorAll<HTMLButtonElement>("[data-add]")
      const next = buttons?.[Math.min(index, buttons.length - 1)]
      ;(next ?? heading.current)?.focus({ preventScroll: true })
    })
  }

  if (!hasPlace || !plans) return null

  if (plans.all && isFirstPlan(plans.cards, place)) {
    return (
      <section data-suggested="first" aria-labelledby="first-plan-title" className="mt-3 flex flex-col gap-1.5 rounded-[18px] border-2 border-brand-ink bg-white p-4 shadow-[5px_5px_0_0_var(--brand-ink)]">
        <h2 id="first-plan-title" className="as-typed break-words font-display text-lg font-bold leading-6">
          {firstPlanTitle(place)}
        </h2>
        <p className="text-sm leading-5 text-brand-muted">{FIRST_PLAN_BODY}</p>
      </section>
    )
  }

  if (!stops.length) return message ? <p role="status" className="text-sm font-semibold leading-5">{message}</p> : null

  return (
    <section data-suggested="stops" aria-labelledby="suggested-title" className="mt-4 flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} id="suggested-title" className="as-typed min-w-0 break-words font-display text-lg font-bold leading-6 outline-none">
          {suggestTitle(place)}
        </h2>
        <button
          type="button"
          aria-expanded={!hidden}
          aria-controls="suggested-list"
          aria-label={hidden ? "show suggested stops" : "hide suggested stops"}
          onClick={() => {
            setHidden(!hidden)
            rememberSuggestionsHidden(!hidden, !!user)
          }}
          className={`-my-2.5 flex min-h-11 flex-none items-center border-0 bg-transparent px-1 text-[13px] font-semibold text-brand-ink underline underline-offset-[3px] ${FOCUS}`}
        >
          {hidden ? "show" : "hide"}
        </button>
      </div>
      <p role="status" className={message && !hidden ? "text-sm font-semibold leading-5" : "sr-only"}>
        {message}
      </p>
      <p aria-live="polite" className="sr-only">
        {turns > 0 && `showing ${threeFrom(stops, start).map((stop) => stop.title).join(", ")}`}
      </p>
      <div id="suggested-list" hidden={hidden} className={hidden ? "hidden" : "flex flex-col gap-2.5"}>
        <ul ref={list} className="m-0 flex list-none flex-col gap-2.5 p-0">
          {threeFrom(stops, start).map((stop, index) => (
            <li key={stop.key} data-stop={stop.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[18px] border-[1.5px] border-brand-ink bg-white px-3.5 py-2.5">
              <div className="flex min-w-0 flex-[1_1_11em] flex-col">
                <span className="as-typed break-words text-base font-semibold leading-[22px]">{stop.title}</span>
                <span className="text-[13px] leading-[18px] text-brand-muted">
                  {stop.town && <span className="as-typed">{stop.town} · </span>}
                  {stop.plans > 1 && `in ${stop.plans} plans · `}from{" "}
                  <a
                    href={stop.from.href}
                    target="_blank"
                    rel="noopener"
                    className={`as-typed inline-block break-words py-[13px] -my-[13px] font-semibold text-brand-ink underline underline-offset-2 ${FOCUS}`}
                  >
                    {fromText(stop.from.name)}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </span>
                {stop.because && <span className="text-[13px] leading-[18px] text-brand-muted">{becauseText(stop)}</span>}
              </div>
              <button
                type="button"
                data-add
                aria-label={`add ${stop.title}`}
                onClick={() => add(stop, index)}
                className={`bg-brand flex min-h-11 flex-none items-center justify-center rounded-full border-2 border-brand-ink px-5 text-[15px] font-bold text-brand-ink ${FOCUS}`}
              >
                add
              </button>
            </li>
          ))}
        </ul>
        {stops.length > SUGGESTIONS_PER_PAGE && (
          <button
            type="button"
            onClick={() => {
              setStart((start + SUGGESTIONS_PER_PAGE) % stops.length)
              setMessage("")
              setTurns(turns + 1)
            }}
            className={`flex min-h-12 w-full items-center justify-center rounded-full border-2 border-brand-ink bg-white text-[15px] font-semibold text-brand-ink ${FOCUS}`}
          >
            more
          </button>
        )}
      </div>
    </section>
  )
}
