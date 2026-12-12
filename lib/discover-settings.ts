import { createClient } from "@/lib/supabase/client"
import { PHOTOS_SWITCH_SETTING_KEY, parseSwitchPercent } from "@/lib/discover-view"

/**
 * Story 93: the share of discover plans that need cover photos before the
 * plans / photos switch shows. Kept in site_content (anyone can read it,
 * admins change it, and migration 117's trigger logs each change), under
 * PHOTOS_SWITCH_SETTING_KEY, as a whole percent in `body`. Missing, or the
 * table out of reach: the default, a third.
 */
export async function fetchPhotosSwitchMinPercent(): Promise<number> {
  try {
    const { data, error } = await createClient()
      .from("site_content")
      .select("body")
      .eq("key", PHOTOS_SWITCH_SETTING_KEY)
      .maybeSingle()
    if (error) return parseSwitchPercent(null)
    return parseSwitchPercent((data as { body?: unknown } | null)?.body)
  } catch {
    return parseSwitchPercent(null)
  }
}

/** Admins only (the table's own rule). Returns the saved number. */
export async function savePhotosSwitchMinPercent(percent: number, adminId: string | null): Promise<number> {
  const value = parseSwitchPercent(percent)
  const { error } = await createClient()
    .from("site_content")
    .upsert(
      {
        key: PHOTOS_SWITCH_SETTING_KEY,
        title: "discover: photos switch threshold",
        body: String(value),
        updated_at: new Date().toISOString(),
        updated_by: adminId,
      },
      { onConflict: "key" },
    )
  if (error) throw error
  return value
}
