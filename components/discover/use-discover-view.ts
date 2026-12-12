"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { logDiscoverViewEvent } from "@/lib/discover-view-events"
import {
  DEFAULT_VIEW,
  parseView,
  pickView,
  readDeviceView,
  VIEW_PARAM,
  withView,
  writeDeviceView,
  type DiscoverView,
} from "@/lib/discover-view"

const storage = () => (typeof window === "undefined" ? null : window.localStorage)

/**
 * Story 68b: which discover view this person sees, and a way to change it.
 *
 * Read in order: ?view= in the link, the account setting when signed in, the
 * device, then "plans". Changing it writes all three (the account only when
 * signed in) and replaces the current history entry, so the back button still
 * steps out of place mode rather than through view switches.
 */
export function useDiscoverView(viewerId: string | null): [DiscoverView, (next: DiscoverView) => void] {
  const [view, setViewState] = useState<DiscoverView>(DEFAULT_VIEW)
  const picked = useRef(false)

  useEffect(() => {
    let cancelled = false
    picked.current = false
    const url = parseView(new URLSearchParams(window.location.search).get(VIEW_PARAM))
    const device = readDeviceView(storage())
    setViewState(pickView({ url, account: null, device }))
    if (!viewerId || url) return
    // The account setting arrives a moment later; it wins unless the person
    // has already switched in the meantime.
    createClient()
      .from("user_preferences")
      .select("discover_view")
      .eq("user_id", viewerId)
      .maybeSingle()
      .then(
        ({ data, error }) => {
          if (cancelled || error || picked.current) return
          const account = parseView((data as { discover_view?: unknown } | null)?.discover_view)
          if (account) setViewState(account)
        },
        () => undefined,
      )
    return () => {
      cancelled = true
    }
  }, [viewerId])

  // Back and forward keep the view the link says.
  useEffect(() => {
    const onPop = () => {
      const url = parseView(new URLSearchParams(window.location.search).get(VIEW_PARAM))
      if (url) setViewState(url)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const setView = useCallback(
    (next: DiscoverView) => {
      picked.current = true
      setViewState((current) => {
        if (current !== next) logDiscoverViewEvent("view_switched", next, null)
        return next
      })
      const { pathname, search, hash } = window.location
      const query = withView(search, next)
      if (query !== search && !(query === "" && search === "?")) {
        window.history.replaceState(window.history.state, "", `${pathname}${query}${hash}`)
      }
      writeDeviceView(storage(), next)
      if (viewerId) {
        void createClient()
          .from("user_preferences")
          .upsert({ user_id: viewerId, discover_view: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
          .then(
            () => undefined,
            () => undefined,
          )
      }
    },
    [viewerId],
  )

  return [view, setView]
}
