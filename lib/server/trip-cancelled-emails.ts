import type { SupabaseClient } from "@supabase/supabase-js"
import { sendTripCancelledEmail } from "@/lib/email-notifications"

/**
 * Story 45: "[owner] cancelled [title]" by email, beside the in-app alert.
 *
 * delete_trip() (migration 104) decides who is told, and only when the trip
 * was not over yet: it writes one trip_cancelled alert per person. This reads
 * those alerts back, so the emails go to exactly the same people, and needs
 * no change to the database function.
 */
export async function sendTripCancelledEmails(
  admin: SupabaseClient,
  params: { ownerId: string; title: string; since: string },
): Promise<{ sent: number; failed: number }> {
  const { data: alerts, error } = await admin
    .from("notifications")
    .select("user_id, metadata")
    .eq("type", "trip_cancelled")
    .eq("metadata->>cancelled_by", params.ownerId)
    .eq("metadata->>title", params.title)
    .gte("created_at", params.since)
  if (error || !alerts?.length) return { sent: 0, failed: 0 }

  const { data: owner } = await admin.from("profiles").select("name").eq("id", params.ownerId).maybeSingle()

  let sent = 0
  let failed = 0
  const seen = new Set<string>()
  for (const alert of alerts) {
    if (!alert.user_id || seen.has(alert.user_id)) continue
    seen.add(alert.user_id)
    // Someone who switched off email, or trip-change emails, still gets the in-app alert.
    const { data: prefs } = await admin
      .from("user_preferences")
      .select("notification_preferences")
      .eq("user_id", alert.user_id)
      .maybeSingle()
    const np = (prefs?.notification_preferences ?? {}) as { email?: boolean; itineraryChanges?: boolean }
    if (np.email === false || np.itineraryChanges === false) continue
    const { data: user } = await admin.auth.admin.getUserById(alert.user_id)
    const email = user?.user?.email
    if (!email) continue
    const result = await sendTripCancelledEmail({
      email,
      userId: alert.user_id,
      owner: owner?.name ?? null,
      title: params.title,
      kind: (alert.metadata as { kind?: string } | null)?.kind ?? null,
    })
    if (result.success) sent++
    else failed++
  }
  return { sent, failed }
}
