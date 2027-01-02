"use client"

import { useCallback, useEffect, useState } from "react"
import { answerLabel, approvePlanAnswer, fetchPlanAnswers, planDuplicateNote, removePlanAnswer, type PlanAnswer } from "@/lib/guest-answers"
import { COHOST_COPY, fetchPlanCohosts, type CohostPerson } from "@/lib/cohosts"
import { RemoveButton } from "./remove-button"

/**
 * For the person who made the plan (story 91): every answer, from people
 * with an account and people who gave just a first name, with "remove"
 * beside each. Answers waiting for an ok ("ask me before a new person sees
 * details") come first, with "let them in". A co-host with no answer is listed
 * last, saying so. Two guests, or a guest and an account, with one name are both
 * kept and marked.
 */
export function PlanAnswers({
  tripId,
  refreshKey,
  onChanged,
}: {
  tripId: string
  /** Changes when the answers on the page do. */
  refreshKey: string
  onChanged: () => void
}) {
  const [answers, setAnswers] = useState<PlanAnswer[]>([])
  const [cohosts, setCohosts] = useState<CohostPerson[]>([])
  const [failed, setFailed] = useState("")

  const load = useCallback(async () => {
    const [list, people] = await Promise.all([fetchPlanAnswers(tripId), fetchPlanCohosts(tripId)])
    return () => {
      setAnswers(list)
      setCohosts(people?.cohosts ?? [])
    }
  }, [tripId])

  useEffect(() => {
    let cancelled = false
    load().then((show) => !cancelled && show())
    return () => {
      cancelled = true
    }
  }, [load, refreshKey])

  const unanswered = cohosts.filter((p) => p.noAnswer)
  if (answers.length === 0 && unanswered.length === 0) return null
  const note = planDuplicateNote(answers)

  return (
    <div className="flex flex-col gap-1.5 border-t-[1.5px] border-brand-line pt-3">
      <h3 className="font-display text-base font-bold leading-6">answers</h3>
      <p className="text-[13px] leading-[18px] text-brand-muted">
        everyone who answered. only you see this list. remove takes someone off the plan.
        {cohosts.length > 0 && " a co-host stays a co-host."}
      </p>
      {answers.some((a) => !a.counts) && (
        <p className="text-[13px] leading-[18px] text-brand-muted">
          “answered without your link” means they found this on discover. they don’t see addresses, notes or names.
        </p>
      )}
      {note && <p className="text-[13px] font-semibold leading-[18px]">{note}</p>}
      <ul className="flex flex-col" aria-label="answers">
        {answers.map((a) => (
          <li
            key={`${a.kind}-${a.id}`}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b-[1.5px] border-brand-line py-1 last:border-b-0"
          >
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="as-typed min-w-0 break-words font-semibold">{a.first_name}</span>
              <span className="text-brand-muted">{answerLabel(a.response)}</span>
              {a.held && (
                <span className="rounded-full border-[1.5px] border-brand-ink px-2 text-xs font-bold leading-5">waiting for you</span>
              )}
              {!a.counts && (
                <span className="rounded-full border-[1.5px] border-brand-ink px-2 text-xs font-bold leading-5">answered without your link</span>
              )}
              {a.possibleDuplicate && (
                <span className="rounded-full bg-brand-ink px-2 text-xs font-bold leading-5 text-white">possible duplicate</span>
              )}
            </span>
            <span className="flex items-center gap-1">
              {a.held && (
                <button
                  type="button"
                  aria-label={`let them in: ${a.first_name}`}
                  className="inline-flex min-h-[44px] items-center rounded-full px-3 text-sm font-semibold text-brand-ink underline underline-offset-[3px] hover:bg-brand-tint"
                  onClick={async () => {
                    setFailed("")
                    try {
                      await approvePlanAnswer(a)
                      const show = await load()
                      show()
                      onChanged()
                    } catch {
                      setFailed("that didn’t save. try again.")
                    }
                  }}
                >
                  let them in
                </button>
              )}
              <RemoveButton
                what={`${a.first_name}’s answer`}
                onRemove={async () => {
                  await removePlanAnswer(a)
                  const show = await load()
                  show()
                  onChanged()
                }}
              />
            </span>
          </li>
        ))}
        {unanswered.map((p) => (
          <li key={p.userId} className="flex min-h-[44px] flex-wrap items-center border-b-[1.5px] border-brand-line py-1 text-sm last:border-b-0">
            <span className="min-w-0 break-words">
              <span className="as-typed font-semibold">{p.firstName}</span>
              {p.username && <span className="as-typed text-brand-muted"> @{p.username}</span>}
              <span className="text-brand-muted"> · {COHOST_COPY.noAnswer}</span>
            </span>
          </li>
        ))}
      </ul>
      <span role="status" className={failed ? "text-sm normal-case text-primary" : "sr-only"}>
        {failed}
      </span>
    </div>
  )
}
