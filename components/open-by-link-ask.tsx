"use client"

import { useState } from "react"
import { Link2, Loader2 } from "lucide-react"
import { CLOSED_DETAIL, CLOSED_LINE, CLOSED_YES, openByLink } from "@/lib/open-by-link"

/** Asked before a closed plan's link is handed out. Closing the sheet leaves the plan as it was. */
export function OpenByLinkAsk({ tripId, className }: { tripId: string; className: string }) {
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle")
  const yes = async () => {
    setState("saving")
    try {
      await openByLink(tripId)
    } catch {
      setState("failed")
    }
  }
  return (
    <div data-open-by-link className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 rounded-[18px] border-2 border-brand-ink bg-white px-4 py-3">
        <p className="font-display text-lg font-bold leading-6">{CLOSED_LINE}</p>
        <p className="text-sm leading-5 text-brand-muted">{CLOSED_DETAIL}</p>
      </div>
      <button type="button" disabled={state === "saving"} aria-busy={state === "saving" || undefined} onClick={() => void yes()} className={`${className} disabled:opacity-60`}>
        {state === "saving" ? (
          <Loader2 className="h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <Link2 className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        )}
        {CLOSED_YES}
      </button>
      <p role="alert" className={state === "failed" ? "text-sm leading-5 text-primary" : "sr-only"}>
        {state === "failed" ? "that didn’t save. nothing changed. try again." : ""}
      </p>
    </div>
  )
}
