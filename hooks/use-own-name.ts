"use client"

import { useCallback, useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { needsName } from "@/lib/display-name"

/**
 * Story 70: does the signed-in person have a name of their own yet?
 *
 * "checking" until we know, "needed" when they have none (or the one on file
 * was made from their email address), "ok" when they do, and "none" when
 * nobody is signed in or there is no profile to read.
 */
export type OwnNameStatus = "checking" | "needed" | "ok" | "none"

export function useOwnName(enabled = true) {
  const [status, setStatus] = useState<OwnNameStatus>(enabled ? "checking" : "none")
  const [userId, setUserId] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    setStatus("checking")
    let cancelled = false
    const supabase = createClient()
    const check = async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const who = data.session?.user
        if (!who) return !cancelled && setStatus("none")
        const { data: profile } = await supabase.from("my_profile").select("name, email").eq("id", who.id).maybeSingle()
        if (cancelled) return
        if (!profile) return setStatus("none")
        setUserId(who.id)
        setStatus(needsName(profile.name, profile.email ?? who.email) ? "needed" : "ok")
      } catch {
        if (!cancelled) setStatus("none")
      }
    }
    check()
    const { data: listener } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") check()
    })
    return () => {
      cancelled = true
      listener?.subscription?.unsubscribe()
    }
  }, [enabled])

  /** Saves the name exactly as typed. Resolves false when it did not save. */
  const save = useCallback(
    async (value: string): Promise<boolean> => {
      if (!userId) return false
      const supabase = createClient()
      const { error } = await supabase.from("profiles").update({ name: value }).eq("id", userId)
      if (error) return false
      await supabase.auth.updateUser({ data: { name: value } }).catch(() => null)
      setStatus("ok")
      return true
    },
    [userId],
  )

  return { status, save }
}
