"use client"

import { useEffect, useId, useRef } from "react"
import { Trash2 } from "lucide-react"
import { DELETE_NO, DELETE_YES, type DeleteAsk } from "@/lib/trip-delete"

/**
 * The one confirm for deleting a trip, event or draft: a sheet from the
 * bottom on a phone, a centred card on a wide screen. It opens with "keep it"
 * focused, and Escape or a tap outside keeps it.
 */
export function DeleteSheet({
  ask,
  deleting,
  error,
  onDelete,
  onKeep,
}: {
  ask: DeleteAsk
  deleting: boolean
  error?: string
  onDelete: () => void
  onKeep: () => void
}) {
  const titleId = useId()
  const bodyId = useId()
  const keep = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    keep.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) onKeep()
    }
    document.addEventListener("keydown", onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = overflow
      before?.focus?.()
    }
  }, [deleting, onKeep])

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6">
      <div aria-hidden="true" className="absolute inset-0 bg-brand-ink/50" onClick={() => !deleting && onKeep()} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="relative flex w-full max-w-md flex-col gap-4 rounded-t-3xl border-2 border-brand-ink bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] lowercase text-brand-ink sm:rounded-3xl sm:shadow-[4px_4px_0_var(--brand-ink)]"
      >
        <h2 id={titleId} className="as-typed break-words font-display text-xl font-bold leading-6">
          {ask.title}
        </h2>
        <div id={bodyId} className="flex flex-col gap-1 text-[15px] leading-[22px]">
          <p>{ask.body}</p>
          <p className="font-semibold">{ask.undo}</p>
        </div>
        {error ? (
          <p role="alert" className="text-sm font-semibold leading-5 text-primary">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onDelete}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-brand-ink font-display text-base font-bold text-white disabled:opacity-70"
          >
            <Trash2 className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
            {deleting ? "deleting…" : DELETE_YES}
          </button>
          <button
            ref={keep}
            type="button"
            disabled={deleting}
            onClick={onKeep}
            className="flex h-12 flex-1 items-center justify-center rounded-full border-2 border-brand-ink bg-white font-display text-base font-bold hover:bg-brand-tint"
          >
            {DELETE_NO}
          </button>
        </div>
      </div>
    </div>
  )
}
