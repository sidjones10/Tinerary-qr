"use client"

import { useSyncExternalStore } from "react"
import { createClient } from "@/lib/supabase/client"

/**
 * A stolen copy starts closed: only its owner can open it, so its share link
 * is a dead page for everyone else. Nothing opens it but its owner saying yes,
 * asked where they hand out the link.
 */
export const CLOSED_LINE = "only you can open this one so far."
export const CLOSED_DETAIL = "say yes and anyone with your link can. it stays off discover."
export const CLOSED_YES = "yes, let my link open it"

// Plans opened on this page, so every share button on it stops asking.
const opened = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Lets anyone with the plan's link open it, and lists it nowhere: some copies
 * from before carry the "on discover" mark although nobody could open them.
 * The database only takes this from the plan's owner.
 */
export async function openByLink(tripId: string): Promise<void> {
  const { data, error } = await createClient()
    .from("itineraries")
    .update({ is_public: true, show_on_discover: false, updated_at: new Date().toISOString() })
    .eq("id", tripId)
    .eq("is_public", false)
    .select("id")
  if (error) throw error
  if (!data?.length) throw new Error("not opened")
  opened.add(tripId)
  listeners.forEach((listener) => listener())
}

/** True while a plan's link is dead for everyone but its owner. */
export function useClosed(tripId: string | null | undefined, isPublic: boolean | null | undefined): boolean {
  const done = useSyncExternalStore(
    subscribe,
    () => !!tripId && opened.has(tripId),
    () => false,
  )
  return !!tripId && isPublic === false && !done
}
