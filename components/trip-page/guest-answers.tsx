"use client"

import { useCallback, useEffect, useState } from "react"
import { answerLabel, duplicateNote, fetchGuestAnswers, removeGuestAnswer, type GuestAnswer } from "@/lib/guest-answers"
import { RemoveButton } from "./remove-button"

/**
 * For the person who made the plan: every answer that came through the link
 * with just a first name. Two devices using the same name are both kept and
 * marked, and any answer can be removed.
 */
export function GuestAnswers({
  tripId,
  refreshKey,
  onChanged,
}: {
  tripId: string
  /** Changes when the answers on the page do. */
  refreshKey: string
  onChanged: () => void
}) {
  const [answers, setAnswers] = useState<GuestAnswer[]>([])

  const load = useCallback(async () => {
    setAnswers(await fetchGuestAnswers(tripId))
  }, [tripId])

  useEffect(() => {
    let cancelled = false
    fetchGuestAnswers(tripId).then((list) => !cancelled && setAnswers(list))
    return () => {
      cancelled = true
    }
  }, [tripId, refreshKey])

  if (answers.length === 0) return null
  const note = duplicateNote(answers)

  return (
    <div className="flex flex-col gap-1.5 border-t-[1.5px] border-brand-line pt-3">
      <h3 className="font-display text-base font-bold leading-6">answers from your link</h3>
      <p className="text-[13px] leading-[18px] text-brand-muted">
        people who answered with just a first name. only you see this list.
      </p>
      {note && <p className="text-[13px] font-semibold leading-[18px]">{note}</p>}
      <ul className="flex flex-col" aria-label="answers from your link">
        {answers.map((a) => (
          <li
            key={a.id}
            className="flex flex-wrap items-center justify-between gap-x-3 border-b-[1.5px] border-brand-line py-1 last:border-b-0"
          >
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="as-typed min-w-0 break-words font-semibold">{a.first_name}</span>
              <span className="text-brand-muted">{answerLabel(a.response)}</span>
              {a.possibleDuplicate && (
                <span className="rounded-full bg-brand-ink px-2 text-xs font-bold leading-5 text-white">
                  possible duplicate
                </span>
              )}
            </span>
            <RemoveButton
              what={`${a.first_name}’s answer`}
              onRemove={async () => {
                await removeGuestAnswer(a.id)
                await load()
                onChanged()
              }}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
