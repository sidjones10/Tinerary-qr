"use client"

import { useEffect, useId, useState } from "react"
import { Check, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import {
  GUEST_RESPONSES,
  getGuestFirstName,
  getGuestToken,
  rememberGuestFirstName,
  validateFirstName,
  type GuestResponse,
} from "@/lib/guest-identity"

interface Counts {
  going: number
  maybe: number
  no: number
}

/**
 * "Are you in?" for someone with no account. A first name and one tap; the
 * answer is saved against this device and can be changed any time.
 */
export function GuestRsvp({
  tripId,
  onResponded,
  noun = "trip",
}: {
  tripId: string
  onResponded?: (r: GuestResponse) => void
  noun?: "trip" | "event"
}) {
  const nameId = useId()
  const errorId = useId()
  const [firstName, setFirstName] = useState("")
  const [saved, setSaved] = useState<GuestResponse | null>(null)
  const [pending, setPending] = useState<GuestResponse | null>(null)
  const [error, setError] = useState("")
  const [counts, setCounts] = useState<Counts | null>(null)
  const [ready, setReady] = useState(false)

  const loadCounts = async () => {
    const { data } = await createClient().rpc("guest_rsvp_counts", { p_itinerary_id: tripId })
    const row = Array.isArray(data) ? data[0] : data
    if (row) setCounts({ going: row.going ?? 0, maybe: row.maybe ?? 0, no: row.no ?? 0 })
  }

  // Read back what this device answered before.
  useEffect(() => {
    let cancelled = false
    setFirstName(getGuestFirstName())
    const token = getGuestToken()
    const run = async () => {
      if (token) {
        const { data } = await createClient().rpc("guest_rsvp_get", {
          p_itinerary_id: tripId,
          p_guest_token: token,
        })
        const row = Array.isArray(data) ? data[0] : data
        if (!cancelled && row) {
          setSaved(row.response as GuestResponse)
          setFirstName(row.first_name)
        }
      }
      await loadCounts()
      if (!cancelled) setReady(true)
    }
    run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId])

  const respond = async (response: GuestResponse) => {
    if (pending) return
    const checked = validateFirstName(firstName)
    if ("error" in checked) {
      setError(checked.error)
      document.getElementById(nameId)?.focus()
      return
    }
    const token = getGuestToken()
    if (!token) {
      setError("Your browser is blocking storage, so we can't save a response on this device.")
      return
    }

    setError("")
    setPending(response)
    const { error: rpcError } = await createClient().rpc("guest_rsvp_respond", {
      p_itinerary_id: tripId,
      p_guest_token: token,
      p_first_name: checked.name,
      p_response: response,
    })
    setPending(null)

    if (rpcError) {
      setError(
        rpcError.code === "42501"
          ? `This ${noun} isn't taking responses right now.`
          : "That didn't save. Check your connection and try again.",
      )
      return
    }

    rememberGuestFirstName(checked.name)
    setFirstName(checked.name)
    setSaved(response)
    onResponded?.(response)
    loadCounts()
  }

  const savedCopy = GUEST_RESPONSES.find((r) => r.value === saved)

  return (
    <section aria-labelledby={`${nameId}-heading`} className="brand-card p-5 sm:p-6">
      <h2 id={`${nameId}-heading`} className="brand-heading text-2xl">
        Are you in?
      </h2>
      <p className="mt-1 text-brand-muted">No account needed. Just your first name.</p>

      <label htmlFor={nameId} className="mt-4 block text-sm font-semibold lowercase">
        First name
      </label>
      <input
        id={nameId}
        type="text"
        autoComplete="given-name"
        maxLength={40}
        value={firstName}
        onChange={(e) => {
          setFirstName(e.target.value)
          if (error) setError("")
        }}
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        placeholder="your first name"
        className="brand-field mt-1.5"
      />

      <div className="mt-4 grid grid-cols-3 gap-2" role="group" aria-label="Your response">
        {GUEST_RESPONSES.map((option) => {
          const isSaved = saved === option.value
          const isPending = pending === option.value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isSaved}
              disabled={!ready || !!pending}
              onClick={() => respond(option.value)}
              className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink px-2 font-display text-base font-bold lowercase transition disabled:opacity-60 ${
                isSaved ? "bg-brand" : "bg-white hover:bg-brand-tint"
              }`}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                isSaved && <Check className="h-4 w-4" aria-hidden="true" strokeWidth={3} />
              )}
              {option.label}
            </button>
          )
        })}
      </div>

      <p id={errorId} role="alert" className={error ? "mt-3 text-sm font-medium text-red-700" : "sr-only"}>
        {error}
      </p>

      <p role="status" className="mt-3 text-sm text-brand-muted">
        {savedCopy
          ? `${savedCopy.done}, ${firstName}. The organiser can see your answer. Tap another to change it.`
          : ""}
      </p>

      {counts && counts.going + counts.maybe + counts.no > 0 && (
        <p className="mt-2 text-sm font-semibold lowercase">
          {counts.going} in · {counts.maybe} maybe · {counts.no} can&apos;t
        </p>
      )}
    </section>
  )
}
