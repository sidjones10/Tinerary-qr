"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"

/**
 * The plan's share link token (story 89), for the owner and people on the
 * plan. Read once per plan per page load through trip_share_token, which
 * answers null for anyone else. Fetched ahead of time, so copying stays
 * inside the tap (iOS refuses a clipboard write after an await).
 */
const tokens = new Map<string, Promise<string | null>>()

export function fetchShareToken(itineraryId: string): Promise<string | null> {
  let pending = tokens.get(itineraryId)
  if (!pending) {
    pending = Promise.resolve(
      createClient()
        .rpc("trip_share_token", { p_itinerary_id: itineraryId })
        .then(({ data, error }) => (!error && typeof data === "string" ? data : null)),
    ).catch(() => null)
    tokens.set(itineraryId, pending)
    // A miss (signed out, not on the plan yet) is asked again next time.
    pending.then((token) => {
      if (!token) tokens.delete(itineraryId)
    })
  }
  return pending
}

/** The share token once known: undefined while asking, null when this person can't have it. */
export function useShareToken(itineraryId: string | null | undefined, enabled = true): string | null | undefined {
  // Kept with the plan it is for, so a different plan never shows a stale token.
  const [got, setGot] = useState<{ id: string; token: string | null } | null>(null)
  useEffect(() => {
    if (!itineraryId || !enabled) return
    let live = true
    fetchShareToken(itineraryId).then((token) => live && setGot({ id: itineraryId, token }))
    return () => {
      live = false
    }
  }, [itineraryId, enabled])
  if (!itineraryId || !enabled) return null
  return got?.id === itineraryId ? got.token : undefined
}
