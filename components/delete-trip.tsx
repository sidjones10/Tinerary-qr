"use client"

import { useCallback, useEffect, useState } from "react"
import { Trash2 } from "lucide-react"
import { DeleteSheet } from "@/components/delete-sheet"
import { createClient } from "@/lib/supabase/client"
import { DELETE_FAILED, DELETE_NOT_YOURS, deleteAsk, deleteLabel, deleteTrip } from "@/lib/trip-delete"
import { cn } from "@/lib/utils"

const LOOK = {
  pill: "inline-flex h-12 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white px-5 font-display text-base font-bold text-brand-ink hover:bg-brand-tint",
  text: "inline-flex h-11 flex-none items-center gap-1 px-1 text-sm font-semibold text-brand-ink underline underline-offset-[3px]",
  action:
    "flex h-12 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white font-display text-base font-bold text-brand-ink hover:bg-brand-tint",
  quiet: "",
}

/**
 * "delete trip" / "delete event" for the owner: the button, the confirm sheet
 * with how many people have answered, and the delete itself. `onDeleted` runs
 * once the trip is gone.
 */
export function DeleteTrip({
  id,
  title,
  kind,
  onDeleted,
  variant = "pill",
  label,
  className,
}: {
  id: string
  title: string
  kind?: string | null
  onDeleted: () => void
  /** "pill" is the full button, "text" the small underlined one on a home card, "action" the big one on a profile card, "quiet" words alone (needs `label`). */
  variant?: "pill" | "text" | "action" | "quiet"
  /** Other words for the button, read out as they are. */
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [answered, setAnswered] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")

  // Everyone who answered, in, maybe or out, guests included.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    createClient()
      .rpc("trip_whos_in", { p_itinerary_id: id, p_guest_token: null })
      .then(({ data, error: e }) => {
        if (!cancelled) setAnswered(e || !Array.isArray(data) ? 0 : data.length)
      })
    return () => {
      cancelled = true
    }
  }, [open, id])

  const keep = useCallback(() => {
    setOpen(false)
    setError("")
  }, [])

  const confirm = async () => {
    setDeleting(true)
    setError("")
    const outcome = await deleteTrip(id)
    if (outcome === "deleted" || outcome === "gone") {
      onDeleted()
      return
    }
    setDeleting(false)
    setError(outcome === "not-yours" ? DELETE_NOT_YOURS : DELETE_FAILED)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={variant === "pill" || label ? undefined : `delete ${title}`}
        className={cn(LOOK[variant], className)}
      >
        {variant !== "quiet" && <Trash2 className="h-[15px] w-[15px] flex-none" strokeWidth={2.5} aria-hidden="true" />}
        {label ?? (variant === "pill" ? deleteLabel(kind) : "delete")}
      </button>
      {open && <DeleteSheet ask={deleteAsk(title, answered)} deleting={deleting} error={error} onDelete={confirm} onKeep={keep} />}
    </>
  )
}
