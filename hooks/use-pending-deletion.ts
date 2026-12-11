"use client"

import { useCallback, useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { scheduledDeletion } from "@/lib/account-deletion"

const KEPT = "tinerary:account-kept"

/**
 * Story 36: the signed-in person's pending deletion date, if any, and the
 * "keep my account" action that cancels it.
 */
export function usePendingDeletion(enabled = true) {
  const [scheduledFor, setScheduledFor] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const supabase = createClient()
    const check = async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const who = data.session?.user
        if (!who) return !cancelled && setScheduledFor(null)
        const { data: profile } = await supabase
          .from("my_profile")
          .select("account_deleted_at, deletion_scheduled_for")
          .eq("id", who.id)
          .maybeSingle()
        if (!cancelled) setScheduledFor(scheduledDeletion(profile))
      } catch {
        if (!cancelled) setScheduledFor(null)
      }
    }
    check()
    const { data: listener } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") check()
    })
    const kept = () => setScheduledFor(null)
    window.addEventListener(KEPT, kept)
    return () => {
      cancelled = true
      listener?.subscription?.unsubscribe()
      window.removeEventListener(KEPT, kept)
    }
  }, [enabled])

  /** Cancels the deletion. Resolves false when it did not go through. */
  const keep = useCallback(async (): Promise<boolean> => {
    const { error } = await createClient().rpc("keep_my_account")
    if (error) return false
    window.dispatchEvent(new Event(KEPT))
    return true
  }, [])

  return { scheduledFor, keep }
}
