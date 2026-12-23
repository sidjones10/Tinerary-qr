"use client"

import { useState } from "react"
import { maskEmail, isMasked } from "@/lib/mask-email"

type Target =
  | { userId: string; emailLogId?: never; waitlistId?: never }
  | { emailLogId: string; userId?: never; waitlistId?: never }
  | { waitlistId: string; userId?: never; emailLogId?: never }

/**
 * Story 81: a masked address with a "reveal" button.
 *
 * The page only ever has the masked address. "reveal" asks the server for the
 * full one; the server writes the reveal to the audit log before answering.
 */
export function RevealEmail({
  masked,
  className = "",
  ...target
}: Target & { masked: string | null | undefined; className?: string }) {
  const [full, setFull] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Belt and braces: never print a full address that slipped through unmasked.
  const shown = full ?? (isMasked(masked) ? masked || "" : maskEmail(masked))
  if (!shown) return null

  async function reveal() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/reveal-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.email) setFull(data.email)
      else setError(data.error || "couldn't reveal")
    } catch {
      setError("couldn't reveal")
    }
    setBusy(false)
  }

  return (
    <span className={`inline-flex items-center gap-2 flex-wrap ${className}`}>
      <span className="as-typed" data-testid="admin-email">{shown}</span>
      {!full && (
        <button
          type="button"
          onClick={reveal}
          disabled={busy}
          className="text-xs underline text-[#d97a4a] disabled:opacity-50"
          aria-label={`reveal email ${shown}`}
        >
          {busy ? "revealing…" : "reveal"}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  )
}

/** Ask the server for a person's full address (logged). Null if refused. */
export async function revealUserEmail(userId: string): Promise<string | null> {
  try {
    const res = await fetch("/api/admin/reveal-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    })
    const data = await res.json().catch(() => ({}))
    return res.ok && data.email ? data.email : null
  } catch {
    return null
  }
}
