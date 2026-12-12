"use client"

import { useState } from "react"
import Link from "next/link"
import * as Dialog from "@radix-ui/react-dialog"
import { Flag, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { REPORT_REASONS, reportOutcome, reportedLine, type ReportReason } from "@/lib/cover-media"

/**
 * Story 66: the labelled "report" on every public discover card. It opens a
 * sheet with plain reasons and sends them to the existing report API
 * (itinerary_reports). While a report is pending, the plan's cover photos
 * are off discover (migration 125) until an admin has looked.
 *
 * Reporting needs an account, so a report can be traced and one person can't
 * pull every photo off discover; signed out, the sheet says so with a link.
 */
export function ReportButton({
  tripId,
  title,
  kind,
  signedIn,
  hasMedia,
  onReported,
  onPhoto = false,
  open: openProp,
  onOpenChange,
  trigger = true,
  className,
}: {
  tripId: string
  title: string
  kind: "trip" | "event"
  signedIn: boolean
  hasMedia: boolean
  /** Called once the report is in, so the card can drop its photos. */
  onReported?: () => void
  /** Drawn over a photo: a solid white pill so it reads on any picture. */
  onPhoto?: boolean
  /** Story 101: opened from full screen's "more" menu instead of its own button. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** false: no button of its own; `open` decides. */
  trigger?: boolean
  className?: string
}) {
  const [openSelf, setOpenSelf] = useState(false)
  const open = openProp ?? openSelf
  const setOpen = (next: boolean) => {
    setOpenSelf(next)
    onOpenChange?.(next)
  }
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [state, setState] = useState<"idle" | "sending" | "sent" | "already" | "own" | "failed">("idle")
  const done = state === "sent" || state === "already"

  const back = () => (typeof window === "undefined" ? "/discover" : `${window.location.pathname}${window.location.search}`)

  const send = async () => {
    if (!reason || state === "sending") return
    setState("sending")
    try {
      const response = await fetch(`/api/itineraries/${encodeURIComponent(tripId)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      })
      const outcome = reportOutcome(response.status)
      if (outcome === "sign-in") return void setState("failed")
      setState(outcome)
    } catch {
      setState("failed")
    }
  }

  const close = (next: boolean) => {
    setOpen(next)
    if (!next) {
      if (done) onReported?.()
      setReason(null)
      setState("idle")
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      {trigger && (
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={`report this ${kind}`}
          className={cn(
            // 44px to tap, drawn smaller.
            "relative inline-flex h-11 flex-none items-center gap-1 px-1 text-[13px] font-semibold",
            "before:absolute before:inset-x-0 before:top-1/2 before:-z-0 before:h-7 before:-translate-y-1/2 before:rounded-full",
            onPhoto ? "text-brand-ink before:bg-white" : "text-brand-muted hover:text-brand-ink",
            className,
          )}
        >
          <Flag className="relative h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
          <span className="relative pr-1">report</span>
        </button>
      </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-brand-ink/50" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-[101] mx-auto flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-3xl border-2 border-brand-ink bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-brand-ink sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:shadow-[4px_4px_0_var(--brand-ink)]"
        >
          <div className="flex items-start gap-3">
            <Dialog.Title className="min-w-0 flex-1 font-display text-xl font-bold leading-6">
              report <span className="as-typed break-words">“{title}”</span>
            </Dialog.Title>
            <Dialog.Close
              aria-label="close"
              className="-mr-2 -mt-2 flex h-11 w-11 flex-none items-center justify-center rounded-full hover:bg-brand-tint"
            >
              <X className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
            </Dialog.Close>
          </div>

          {!signedIn ? (
            <>
              <Dialog.Description className="text-[15px] leading-[22px]">
                reports come from people with an account, so we can follow up. it takes a minute.
              </Dialog.Description>
              <Link
                href={`/auth?redirectTo=${encodeURIComponent(back())}`}
                className="bg-brand flex h-12 items-center justify-center rounded-full border-2 border-brand-ink font-display text-base font-bold"
              >
                sign in to report
              </Link>
            </>
          ) : done ? (
            <>
              <Dialog.Description role="status" className="text-[15px] leading-[22px]">
                {state === "already" ? "you’ve already reported this one. we’ll take a look." : reportedLine(hasMedia)}
              </Dialog.Description>
              <Dialog.Close className="bg-brand flex h-12 items-center justify-center rounded-full border-2 border-brand-ink font-display text-base font-bold">
                done
              </Dialog.Close>
            </>
          ) : (
            <>
              <Dialog.Description className="text-[15px] leading-[22px]">
                what’s wrong with it? {hasMedia ? "its photos come off discover until we’ve looked." : ""}
              </Dialog.Description>
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">reason</legend>
                {REPORT_REASONS.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-2 text-[15px] font-semibold",
                      reason === option.value ? "border-brand-ink bg-brand-tint" : "border-brand-line",
                    )}
                  >
                    <input
                      type="radio"
                      name={`report-${tripId}`}
                      value={option.value}
                      checked={reason === option.value}
                      onChange={() => setReason(option.value)}
                      className="h-5 w-5 flex-none accent-[var(--brand-ink)]"
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
              {state === "failed" && (
                <p role="alert" className="text-sm font-semibold text-primary">
                  that didn’t send. check your connection and try again.
                </p>
              )}
              {state === "own" && (
                <p role="alert" className="text-sm font-semibold text-primary">
                  this one can’t be reported from here.
                </p>
              )}
              <button
                type="button"
                onClick={send}
                disabled={!reason || state === "sending"}
                className="bg-brand flex h-12 items-center justify-center rounded-full border-2 border-brand-ink font-display text-base font-bold disabled:opacity-50"
              >
                {state === "sending" ? "sending…" : "send report"}
              </button>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
