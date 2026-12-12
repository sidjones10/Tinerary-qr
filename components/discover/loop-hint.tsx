"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { ArrowLeftRight, ArrowUpDown } from "lucide-react"

/**
 * Story 67: the "two ways to move" hint. Story 93: shown once per person,
 * ever. The device remembers it (LOOP_HINT_KEY), and so does the account
 * when someone is signed in (their user metadata, ACCOUNT_FLAG), so it does
 * not come back on a new phone, a new browser or after clearing storage.
 */
export const LOOP_HINT_KEY = "discover_loop_hint_seen"
export const ACCOUNT_FLAG = "discover_loop_hint_seen"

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
 * Whether this person has seen the hint: null while the account is being
 * asked, then true or false. markSeen() writes it to the device and, when
 * signed in, to the account. Seen on this device before signing in counts
 * for the account too.
 */
export function useLoopHintSeen(viewerId: string | null): { seen: boolean | null; markSeen: () => void } {
  const [seen, setSeen] = useState<boolean | null>(null)

  const saveToAccount = useCallback(() => {
    void createClient()
      .auth.updateUser({ data: { [ACCOUNT_FLAG]: true } })
      .then(
        () => undefined,
        () => undefined,
      )
  }, [])

  useEffect(() => {
    let cancelled = false
    const onDevice = loopHintSeen()
    if (!viewerId) {
      setSeen(onDevice)
      return
    }
    setSeen(null)
    createClient()
      .auth.getUser()
      .then(
        ({ data }) => {
          if (cancelled) return
          const onAccount = data.user?.user_metadata?.[ACCOUNT_FLAG] === true
          if (onAccount) markLoopHintSeen()
          else if (onDevice) saveToAccount()
          setSeen(onAccount || onDevice)
        },
        () => !cancelled && setSeen(onDevice),
      )
    return () => {
      cancelled = true
    }
  }, [viewerId, saveToAccount])

  const markSeen = useCallback(() => {
    markLoopHintSeen()
    setSeen(true)
    if (viewerId) saveToAccount()
  }, [viewerId, saveToAccount])

  return { seen, markSeen }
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
