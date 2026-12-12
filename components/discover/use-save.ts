"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { saveHref } from "@/lib/save-steal"
import type { DiscoverCardData } from "@/lib/discover"

/**
 * Save and un-save a discover plan, as the discover card does it: signed
 * out, story 94's email-only save page; signed in, toggle_save with the
 * count moved at once and put back if the save fails.
 */
export function useSave(card: DiscoverCardData, viewerId: string | null, onSavedChange?: (saved: boolean) => void) {
  const [saved, setSaved] = useState(card.saved)
  const [saving, setSaving] = useState(false)

  const toggle = async () => {
    if (!viewerId) {
      window.location.assign(saveHref(card.id, `${window.location.pathname}${window.location.search}`))
      return
    }
    if (saving) return
    setSaving(true)
    const next = !saved
    setSaved(next)
    const { data, error } = await createClient().rpc("toggle_save", { user_uuid: viewerId, itinerary_uuid: card.id })
    setSaving(false)
    if (error) {
      setSaved(!next)
      return
    }
    const stored = Array.isArray(data) ? data[0]?.is_saved : (data as { is_saved?: unknown } | null)?.is_saved
    if (typeof stored === "boolean" && stored !== next) setSaved(stored)
    onSavedChange?.(typeof stored === "boolean" ? stored : next)
  }

  return { saved, toggle }
}
