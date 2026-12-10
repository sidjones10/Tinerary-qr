"use client"

import { useState } from "react"
import { EXTRAS_FOCUS } from "./extras-styles"

const LINK = `inline-flex min-h-[44px] items-center text-[13px] font-semibold underline underline-offset-[3px] disabled:opacity-60 ${EXTRAS_FOCUS}`

/**
 * "remove", then "yes, remove" or "keep". What is removed is hidden for
 * everyone; nothing is deleted.
 */
export function RemoveButton({
  what,
  onRemove,
  className = "",
}: {
  /** Names the thing for screen readers: "remove a jacket". */
  what: string
  onRemove: () => Promise<void>
  className?: string
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (!asking) {
    return (
      <button type="button" aria-label={`remove ${what}`} onClick={() => setAsking(true)} className={`${LINK} ${className}`}>
        remove
      </button>
    )
  }

  return (
    <span className={`inline-flex flex-wrap items-center gap-x-3 ${className}`}>
      <button
        type="button"
        disabled={busy}
        aria-label={`yes, remove ${what}`}
        className={LINK}
        onClick={async () => {
          setBusy(true)
          setFailed(false)
          try {
            await onRemove()
          } catch {
            setFailed(true)
            setBusy(false)
          }
        }}
      >
        {busy ? "removing…" : "yes, remove"}
      </button>
      {!busy && (
        <button type="button" aria-label={`keep ${what}`} className={LINK} onClick={() => setAsking(false)}>
          keep
        </button>
      )}
      {failed && (
        <span role="alert" className="text-[13px] font-semibold text-[color:var(--brand-pink-text)]">
          that didn’t work. try again.
        </span>
      )}
    </span>
  )
}
