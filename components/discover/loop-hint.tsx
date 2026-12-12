"use client"

import { useEffect, useRef } from "react"
import { ArrowLeftRight, ArrowUpDown } from "lucide-react"

/** Story 67: shown once per device, the first time a visitor reaches a card with photos. */
export const LOOP_HINT_KEY = "discover_loop_hint_seen"

export function loopHintSeen(): boolean {
  try {
    return localStorage.getItem(LOOP_HINT_KEY) === "1"
  } catch {
    // No storage: don't nag on every visit.
    return true
  }
}

export function markLoopHintSeen() {
  try {
    localStorage.setItem(LOOP_HINT_KEY, "1")
  } catch {
    // ignore
  }
}

/**
 * "two ways to move": up and down is the next plan from everywhere; sideways
 * is into this plan, its photos then the plan. Sits over the card; "got it"
 * (or escape) closes it for good.
 */
export function LoopHint({ keys, kind, onDone }: { keys: boolean; kind: "trip" | "event"; onDone: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    button.current?.focus({ preventScroll: true })
  }, [])
  const row = "flex items-start gap-3"
  const icon = "mt-0.5 h-6 w-6 flex-none"
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="loop-hint-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onDone()
        }
      }}
      className="absolute inset-x-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-4 rounded-3xl border-2 border-brand-ink bg-white p-5 text-brand-ink shadow-[4px_4px_0_var(--brand-ink)]"
    >
      <h2 id="loop-hint-title" className="font-display text-[22px] font-bold leading-7">
        two ways to move
      </h2>
      <p className={row}>
        <ArrowUpDown className={icon} strokeWidth={2.5} aria-hidden="true" />
        <span>
          <span className="block font-bold">{keys ? "↑ or ↓" : "swipe up or down"}</span>
          <span className="block text-[15px] text-brand-muted">the next plan, from everywhere</span>
        </span>
      </p>
      <p className={row}>
        <ArrowLeftRight className={icon} strokeWidth={2.5} aria-hidden="true" />
        <span>
          <span className="block font-bold">{keys ? "→ or ←" : "swipe sideways"}</span>
          <span className="block text-[15px] text-brand-muted">into this {kind}: the photos, then the plan</span>
        </span>
      </p>
      <button
        ref={button}
        type="button"
        onClick={onDone}
        className="bg-brand flex h-12 items-center justify-center rounded-full border-2 border-brand-ink font-display text-base font-bold"
      >
        got it
      </button>
      <p className="text-center text-[13px] text-brand-muted">you’ll only see this once.</p>
    </div>
  )
}
