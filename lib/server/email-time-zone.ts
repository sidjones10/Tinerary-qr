import type { SupabaseClient } from "@supabase/supabase-js"
import { TIME_ZONE_CHOICES, chosenTimeZone } from "@/lib/device-defaults"
import { isValidTimeZone } from "@/lib/timezone"

/**
 * The zone to show times in for an email to this person: the one they picked
 * in settings, else the zone of the device they used (when the request sent
 * one), else null, which the email shows as utc, said out loud.
 */
export async function emailTimeZone(
  admin: SupabaseClient | null,
  userId: string,
  deviceZone?: unknown,
): Promise<string | null> {
  if (admin) {
    try {
      const { data } = await admin
        .from("user_preferences")
        .select("language_preferences")
        .eq("user_id", userId)
        .maybeSingle()
      const picked = chosenTimeZone(data?.language_preferences as Record<string, unknown> | null)
      if (picked) return TIME_ZONE_CHOICES[picked]
    } catch {
      // Fall through to the device's zone.
    }
  }
  return isValidTimeZone(deviceZone) ? deviceZone : null
}
