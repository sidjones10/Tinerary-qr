"use client"

import { editHref } from "@/lib/start-flow"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { stealAgainHref, stealHref, stealStep } from "@/lib/steal"
import { CopyToKeep } from "@/components/copy-to-keep"
import { logGrowthEvent } from "@/lib/growth"
import { logDiscoverStealIfFromDiscover } from "@/lib/discover-events"
import { STEAL_OFF_MESSAGE } from "@/lib/who-sees"

/**
 * The one place a trip gets stolen. Signed out: the copy is
 * shown, and keeping it asks for an email and a date of birth (story 94),
 * then back here. Signed in: copy the trip and open the
 * copy for editing.
 */
export default function StealTripPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const again = useSearchParams().get("again") === "1"
  const { user, isLoading } = useAuth()
  const [error, setError] = useState("")
  const [myCopyId, setMyCopyId] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (isLoading || !id) return
    if (!user) {
      // Counted once per device per half hour by the database (story 94).
      logGrowthEvent("steal_tapped", id)
      return
    }
    if (started.current) return
    started.current = true

    const supabase = createClient()
    const copy = async () => {
      // Someone who already stole this plan is asked first, unless they
      // chose "make another copy".
      if (!again) {
        const { data: mine } = await supabase
          .from("itineraries")
          .select("id")
          .eq("user_id", user.id)
          .eq("stolen_from_id", id)
          .order("created_at", { ascending: true })
          .limit(1)
        const step = stealStep({ again, myCopyId: mine?.[0]?.id ?? null })
        if (step.ask) {
          setMyCopyId(step.copyId)
          return null
        }
      }
      return supabase.rpc("steal_itinerary", again ? { p_source_id: id, p_again: true } : { p_source_id: id })
    }

    copy()
      .then((result) => {
        if (!result) return
        const { data, error: rpcError } = result
        if (rpcError || !data) {
          setError(
            rpcError?.hint === "steal_off"
              ? STEAL_OFF_MESSAGE
              : rpcError?.code === "42501"
                ? "this isn’t open to copy any more."
                : typeof navigator !== "undefined" && navigator.onLine === false
                  ? "you’re offline. check your connection, then try again."
                  : "that’s on us, not you. try again in a minute.",
          )
          return
        }
        // Their own trip comes back unchanged; anything else is the new copy.
        // A copy that started on discover is counted there (story 67).
        if (data !== id) logDiscoverStealIfFromDiscover(id)
        router.replace(data === id ? `/event/${id}` : `${editHref(data)}&stolen=1`)
      })
      .catch(() => setError(typeof navigator !== "undefined" && navigator.onLine === false ? "you’re offline. check your connection, then try again." : "that’s on us, not you. try again in a minute."))
  }, [id, user, isLoading, router, again])

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        {!isLoading && !user && id ? (
          <CopyToKeep id={id} next={again ? stealAgainHref(id) : stealHref(id)} backHref={`/event/${id}`} />
        ) : myCopyId ? (
          <div className="brand-card p-6">
            <h1 className="brand-heading text-2xl lowercase">you already have a copy</h1>
            <p className="mt-2 text-brand-muted lowercase">you stole this one before. open it, or start a fresh copy.</p>
            <div className="mt-5 flex flex-col gap-3">
              <Link href={`/event/${myCopyId}`} className="btn-brand lowercase">
                open my copy
              </Link>
              <a href={stealAgainHref(id)} className="btn-brand-outline lowercase">
                make another copy
              </a>
            </div>
          </div>
        ) : error ? (
          <div className="brand-card p-6">
            <h1 className="brand-heading text-2xl lowercase">that didn’t work</h1>
            <p role="alert" className="mt-2 text-brand-muted">
              {error}
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                className="btn-brand"
                onClick={() => {
                  started.current = false
                  setError("")
                  router.refresh()
                  window.location.reload()
                }}
              >
                try again
              </button>
              <Link href={`/event/${id}`} className="btn-brand-outline">
                back to the plan
              </Link>
            </div>
          </div>
        ) : (
          <p role="status" className="flex items-center gap-3 font-display text-xl font-bold lowercase">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            making your copy…
          </p>
        )}
      </main>
    </div>
  )
}
