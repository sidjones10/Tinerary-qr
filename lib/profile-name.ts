import { createClient } from "@/lib/supabase/client"

type NameRow = { name?: string | null; username?: string | null } | null

/** The name a person is greeted by: their name, else their username, else nothing. */
export function nameFromProfile(row: NameRow): string {
  return (row?.name || row?.username || "").trim()
}

/** How long one answer is shared. Long enough for a page load, short enough that an edit shows on the next page. */
export const NAME_SHARE_MS = 5000

/**
 * Wraps a lookup so that callers asking for the same id at the same time share
 * one request. A failed lookup is never kept.
 */
export function shareLookups<T>(lookup: (id: string) => Promise<T>, keepMs: number, now: () => number = Date.now) {
  const held = new Map<string, { at: number; value: Promise<T> }>()
  return (id: string): Promise<T> => {
    const hit = held.get(id)
    if (hit && now() - hit.at < keepMs) return hit.value
    const value = lookup(id)
    held.set(id, { at: now(), value })
    value.catch(() => {
      if (held.get(id)?.value === value) held.delete(id)
    })
    return value
  }
}

/**
 * The signed-in person's name. The header, the home greeting and the
 * onboarding wrapper all ask on page load; they share one request.
 */
export const fetchProfileName = shareLookups(async (userId: string): Promise<string> => {
  const { data, error } = await createClient().from("profiles").select("name, username").eq("id", userId).maybeSingle()
  if (error) throw error
  return nameFromProfile(data)
}, NAME_SHARE_MS)
