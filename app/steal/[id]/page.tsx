"use client"

import { editHref } from "@/lib/start-flow"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { SiteHeader } from "@/components/site/site-header"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { stealSignupHref } from "@/lib/steal"

/**
 * The one place a trip gets stolen. Signed out: go and make an account, then
 * come back here. Signed in: copy the trip and open the copy for editing.
 */
export default function StealTripPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { user, isLoading } = useAuth()
  const [error, setError] = useState("")
  const started = useRef(false)

  useEffect(() => {
    if (isLoading || !id) return
    if (!user) {
      router.replace(stealSignupHref(id))
      return
    }
    if (started.current) return
    started.current = true

    createClient()
      .rpc("steal_itinerary", { p_source_id: id })
      .then(({ data, error: rpcError }) => {
        if (rpcError || !data) {
          setError(
            rpcError?.code === "42501"
              ? "This trip isn't public any more, so it can't be copied."
              : "We couldn't copy this trip. Check your connection and try again.",
          )
          return
        }
        // Their own trip comes back unchanged; anything else is the new copy.
        router.replace(data === id ? `/event/${id}` : `${editHref(data)}&stolen=1`)
      })
  }, [id, user, isLoading, router])

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        {error ? (
          <div className="brand-card p-6">
            <h1 className="brand-heading text-2xl">That didn&apos;t work</h1>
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
                Try again
              </button>
              <Link href={`/event/${id}`} className="btn-brand-outline">
                Back to the trip
              </Link>
            </div>
          </div>
        ) : (
          <p role="status" className="flex items-center gap-3 font-display text-xl font-bold lowercase">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            Making your copy…
          </p>
        )}
      </main>
    </div>
  )
}
