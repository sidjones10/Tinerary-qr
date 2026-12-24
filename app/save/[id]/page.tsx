"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { CopyToKeep } from "@/components/copy-to-keep"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { saveHref, saveReturnPath } from "@/lib/save-steal"

/**
 * Story 94: where "save" goes for someone who is not signed in. Signed out:
 * the plan is shown, and keeping it asks for an email and a date of birth.
 * Signed in (from the emailed link): the plan is saved to their list, once,
 * and they are back on the plan they tapped "save" on.
 */
export default function SavePlanPage() {
  const { id } = useParams<{ id: string }>()
  const back = useSearchParams().get("back")
  const router = useRouter()
  const { user, isLoading } = useAuth()
  const [failed, setFailed] = useState(false)
  const started = useRef(false)
  const offline = typeof navigator !== "undefined" && navigator.onLine === false
  const returnTo = id ? saveReturnPath(id, back) : "/"

  useEffect(() => {
    if (isLoading || !id || !user || started.current) return
    started.current = true
    const supabase = createClient()
    const save = async () => {
      // Saving is a toggle: only flip it when it is not saved yet, so a second
      // trip through here never un-saves the plan.
      const { data: mine } = await supabase
        .from("saved_itineraries")
        .select("itinerary_id")
        .eq("user_id", user.id)
        .eq("itinerary_id", id)
        .eq("type", "save")
        .limit(1)
      if (Array.isArray(mine) && mine.length > 0) return true
      const { error } = await supabase.rpc("toggle_save", { user_uuid: user.id, itinerary_uuid: id })
      return !error
    }
    save()
      .then((ok) => (ok ? router.replace(returnTo) : setFailed(true)))
      .catch(() => setFailed(true))
  }, [id, user, isLoading, router, returnTo])

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        {!isLoading && !user && id ? (
          <CopyToKeep id={id} next={saveHref(id, back || "")} backHref={returnTo} />
        ) : failed ? (
          <div className="brand-card p-6">
            <h1 className="brand-heading text-2xl lowercase">that didn’t save</h1>
            <p role="alert" className="mt-2 text-brand-muted lowercase">
              {offline ? "you’re offline. check your connection, then try again." : "that’s on us, not you. try again in a minute."}
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                className="btn-brand lowercase"
                onClick={() => {
                  started.current = false
                  setFailed(false)
                  window.location.reload()
                }}
              >
                try again
              </button>
              <Link href={returnTo} className="btn-brand-outline lowercase">
                back to the plan
              </Link>
            </div>
          </div>
        ) : (
          <p role="status" className="flex items-center gap-3 font-display text-xl font-bold lowercase">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            saving…
          </p>
        )}
      </main>
    </div>
  )
}
