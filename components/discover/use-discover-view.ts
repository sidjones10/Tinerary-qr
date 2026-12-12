"use client"

import { useCallback, useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { parseView, readDeviceView, writeDeviceView, type DiscoverView } from "@/lib/discover-view"

const storage = () => (typeof window === "undefined" ? null : window.localStorage)

/**
 * Story 101: the view this person chose last, "standard" or "full", so
 * discover opens that way next time. The link (?view=full) is read by the
 * feed itself and always wins; this is what applies when the link says
 * nothing. Kept on the account when signed in (user_preferences.discover_view)
 * and on the device always.
 *
 * `remembered` is null until known (the account answers a moment later).
 */
export function useRememberedView(viewerId: string | null): { remembered: DiscoverView | null; remember: (view: DiscoverView) => void } {
  const [remembered, setRemembered] = useState<DiscoverView | null>(null)

  useEffect(() => {
    let cancelled = false
    const device = readDeviceView(storage())
    if (!viewerId) {
      setRemembered(device ?? "standard")
      return
    }
    setRemembered(null)
    createClient()
      .from("user_preferences")
      .select("discover_view")
      .eq("user_id", viewerId)
      .maybeSingle()
      .then(
        ({ data, error }) => {
          if (cancelled) return
          const account = error ? null : parseView((data as { discover_view?: unknown } | null)?.discover_view)
          // Chosen on this device before the account was known: the account keeps it too.
          if (!error && !account && device) save(viewerId, device)
          setRemembered(account ?? device ?? "standard")
        },
        () => !cancelled && setRemembered(device ?? "standard"),
      )
    return () => {
      cancelled = true
    }
  }, [viewerId])

  const remember = useCallback(
    (view: DiscoverView) => {
      writeDeviceView(storage(), view)
      if (viewerId) save(viewerId, view)
    },
    [viewerId],
  )

  return { remembered, remember }
}

function save(viewerId: string, view: DiscoverView) {
  void createClient()
    .from("user_preferences")
    .upsert({ user_id: viewerId, discover_view: view, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    .then(
      () => undefined,
      () => undefined,
    )
}
