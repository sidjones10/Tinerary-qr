"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { DeleteSheet } from "@/components/delete-sheet"
import { DeleteTrip } from "@/components/delete-trip"
import { deleteHomeDraft } from "@/lib/home-data"
import { MISSING_BUTTON, MISSING_LINE, NOT_DOING, sittingHref, sittingTail, type SittingPlan } from "@/lib/sitting-plan"
import { DELETE_FAILED, deleteDraftAsk } from "@/lib/trip-delete"

const QUIET = "inline-flex min-h-[44px] items-center text-left text-sm font-semibold text-brand-ink underline underline-offset-[3px]"

/** "not doing this one" on a draft: the same confirm as the draft's own delete. */
function DropDraft({ plan, userId, onDeleted }: { plan: SittingPlan; userId: string; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")

  const drop = async () => {
    setDeleting(true)
    setError("")
    try {
      await deleteHomeDraft(userId, plan.id)
      onDeleted()
    } catch {
      setDeleting(false)
      setError(DELETE_FAILED)
    }
  }

  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={QUIET}>
        {NOT_DOING}
      </button>
      {asking && (
        <DeleteSheet
          ask={deleteDraftAsk(plan.title)}
          deleting={deleting}
          error={error}
          onDelete={() => void drop()}
          onKeep={() => {
            setAsking(false)
            setError("")
          }}
        />
      )}
    </>
  )
}

/** Story 117: the plan left longest, what it's missing, and one button that opens it right there. */
export function SittingCard({ plan, userId, onDeleted }: { plan: SittingPlan; userId: string; onDeleted: () => void }) {
  return (
    <section
      aria-labelledby="home-sitting"
      className="mx-auto mb-7 flex max-w-[1040px] flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-white p-4 shadow-[4px_4px_0_var(--brand-ink)] md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-6 md:px-6 md:py-5"
    >
      <div className="flex min-w-0 flex-col gap-0.5 md:flex-1">
        <h2 id="home-sitting" className="break-words font-display text-xl font-bold leading-6">
          <span className="as-typed">{plan.title}</span> {sittingTail(plan)}
        </h2>
        <p className="text-[15px] leading-[22px] text-brand-muted">{MISSING_LINE[plan.missing]}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Link
          href={sittingHref(plan)}
          className="bg-brand inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full border-2 border-brand-ink px-6 font-display text-base font-bold md:flex-none"
        >
          {MISSING_BUTTON[plan.missing]}
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
        </Link>
        {plan.source === "draft" ? (
          <DropDraft plan={plan} userId={userId} onDeleted={onDeleted} />
        ) : (
          <DeleteTrip id={plan.id} title={plan.title} kind={plan.kind} variant="quiet" label={NOT_DOING} className={QUIET} onDeleted={onDeleted} />
        )}
      </div>
    </section>
  )
}
