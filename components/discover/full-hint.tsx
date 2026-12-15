"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowDownToLine, ArrowLeftRight, ArrowUpDown } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { FULL_HINT_KEY } from "@/lib/full-screen"

/**
 * Story 101: the "you’re in full screen" hint, once per person, ever (as
 * story 93 made the old two-ways hint). The device remembers it, and so does
 * the account when someone is signed in (their user metadata), so it does not
 * come back on a new phone, a new browser or after clearing storage.
 */
function seenOnDevice(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1"
  } catch {
    // No storage: don't nag on every visit.
    return true
  }
}

function markOnDevice(key: string) {
  try {
    localStorage.setItem(key, "1")
  } catch {
    // ignore
  }
}

/** null while the account is being asked, then true or false. markSeen() writes the device and the account. */
export function useFullHintSeen(viewerId: string | null): { seen: boolean | null; markSeen: () => void } {
  return useHintSeen(FULL_HINT_KEY, viewerId)
}

/** Any once-ever hint, remembered under `key` on the device and on the account (story 107 uses it too). */
export function useHintSeen(key: string, viewerId: string | null): { seen: boolean | null; markSeen: () => void } {
  const [seen, setSeen] = useState<boolean | null>(null)

  const saveToAccount = useCallback(() => {
    void createClient()
      .auth.updateUser({ data: { [key]: true } })
      .then(
        () => undefined,
        () => undefined,
      )
  }, [key])

  useEffect(() => {
    let cancelled = false
    const onDevice = seenOnDevice(key)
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
          const onAccount = data.user?.user_metadata?.[key] === true
          if (onAccount) markOnDevice(key)
          else if (onDevice) saveToAccount()
          setSeen(onAccount || onDevice)
        },
        () => !cancelled && setSeen(onDevice),
      )
    return () => {
      cancelled = true
    }
  }, [key, viewerId, saveToAccount])

  const markSeen = useCallback(() => {
    markOnDevice(key)
    setSeen(true)
    if (viewerId) saveToAccount()
  }, [key, viewerId, saveToAccount])

  return { seen, markSeen }
}

const KEY =
  "inline-flex h-8 min-w-8 flex-none items-center justify-center rounded-lg border-2 border-brand-ink bg-white px-1.5 text-[13px] font-bold shadow-[2px_2px_0_var(--brand-ink)]"

/**
 * Pages 10 (touch) and 11 (keys) of the full-screen mockups. Which one is
 * decided by what the device has, not the screen width. No single-letter
 * keys: story 101 dropped "s to steal".
 */
export function FullHint({ keys, onDone }: { keys: boolean; onDone: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    button.current?.focus({ preventScroll: true })
  }, [])
  const row = "flex items-start gap-3"
  const icon = "flex h-10 w-10 flex-none items-center justify-center rounded-full border-2 border-brand-ink bg-brand-soft"
  const rows = keys
    ? [
        { keys: ["↑", "↓"], what: "previous or next plan" },
        { keys: ["←", "→"], what: "this plan’s photos, then the plan" },
        { keys: ["esc"], what: "leave full screen. so does the ×" },
      ]
    : null
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="full-hint-title"
      data-full-hint={keys ? "keys" : "touch"}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onDone()
        }
      }}
      className="absolute inset-x-3 top-1/2 z-30 flex max-h-[calc(100%-24px)] -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-3xl border-2 border-brand-ink bg-white p-5 text-brand-ink shadow-[4px_4px_0_var(--brand-ink)]"
    >
      <h2 id="full-hint-title" className="font-display text-[24px] font-bold leading-7">
        you’re in full screen
      </h2>
      {rows ? (
        rows.map((r) => (
          <p key={r.what} className="flex items-center gap-3">
            <span className="flex w-[76px] flex-none gap-1.5">
              {r.keys.map((k) => (
                <kbd key={k} className={KEY}>
                  {k}
                </kbd>
              ))}
            </span>
            <span className="text-[15px] font-semibold">{r.what}</span>
          </p>
        ))
      ) : (
        <>
          <p className={row}>
            <span className={icon} aria-hidden="true">
              <ArrowUpDown className="h-5 w-5" strokeWidth={2.5} />
            </span>
            <span>
              <span className="block font-bold">swipe up or down</span>
              <span className="block text-[15px] text-brand-muted">the next plan, or the one before</span>
            </span>
          </p>
          <p className={row}>
            <span className={icon} aria-hidden="true">
              <ArrowLeftRight className="h-5 w-5" strokeWidth={2.5} />
            </span>
            <span>
              <span className="block font-bold">swipe sideways</span>
              <span className="block text-[15px] text-brand-muted">this plan’s photos, then the plan itself</span>
            </span>
          </p>
          <p className={row}>
            <span className={icon} aria-hidden="true">
              <ArrowDownToLine className="h-5 w-5" strokeWidth={2.5} />
            </span>
            <span>
              <span className="block font-bold">pull down from the top</span>
              <span className="block text-[15px] text-brand-muted">leaves full screen. so does the ×</span>
            </span>
          </p>
        </>
      )}
      <button
        ref={button}
        type="button"
        onClick={onDone}
        className="flex h-12 flex-none items-center justify-center rounded-full border-2 border-brand-ink bg-brand-ink font-display text-base font-bold text-white"
      >
        got it
      </button>
      <p className="text-center text-[13px] text-brand-muted">you’ll only see this once.</p>
    </div>
  )
}
