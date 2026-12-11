// Story 44: the evening digest, wired to Supabase (migration 121) and Resend.
// Server only: everything here uses the service-role client.

import type { SupabaseClient } from "@supabase/supabase-js"
import { runActivityDigest, type DigestDeps, type DigestItem, type DigestResult } from "@/lib/activity-digest"
import { sendActivityDigestEmail } from "@/lib/activity-emails"
import { SUPPRESSED_STATUSES } from "@/lib/bulk-email"
import { APP_URL } from "@/lib/email-notifications"

type ItemRow = {
  itinerary_id: string
  owner_id: string
  title: string | null
  slug: string | null
  timezone: string | null
  window_start: string
  going: number
  maybe: number
  cant: number
  comments: number
}

/** True when this address bounced or marked us as spam; it gets only security email. */
export async function isSuppressedAddress(admin: SupabaseClient, email: string): Promise<boolean> {
  const { count } = await admin
    .from("email_logs")
    .select("id", { count: "exact", head: true })
    .ilike("recipient_email", email.trim().replace(/[\\%_]/g, "\\$&"))
    .in("status", SUPPRESSED_STATUSES as unknown as string[])
  return (count ?? 0) > 0
}

export function supabaseDigestDeps(admin: SupabaseClient): DigestDeps {
  return {
    async items(until) {
      const { data, error } = await admin.rpc("activity_digest_items", { p_until: until.toISOString() })
      if (error) throw new Error(`activity_digest_items: ${error.message}`)
      return ((data as ItemRow[]) || []).map(
        (r): DigestItem => ({
          itineraryId: r.itinerary_id,
          ownerId: r.owner_id,
          title: r.title,
          slug: r.slug,
          timezone: r.timezone,
          windowStart: r.window_start,
          going: r.going,
          maybe: r.maybe,
          cant: r.cant,
          comments: r.comments,
        }),
      )
    },
    async owner(userId) {
      const [{ data: profile }, { data: prefs }] = await Promise.all([
        admin.from("profiles").select("email, name").eq("id", userId).maybeSingle(),
        admin.from("user_preferences").select("notification_preferences, language_preferences").eq("user_id", userId).maybeSingle(),
      ])
      if (!profile) return null
      return {
        email: profile.email ?? null,
        name: profile.name ?? null,
        notificationPrefs: (prefs?.notification_preferences as Record<string, unknown>) ?? null,
        languagePrefs: (prefs?.language_preferences as Record<string, unknown>) ?? null,
      }
    },
    isSuppressed: (email) => isSuppressedAddress(admin, email),
    async claim(c) {
      const { data, error } = await admin.rpc("claim_activity_digest", {
        p_itinerary_id: c.itineraryId,
        p_user_id: c.userId,
        p_local_date: c.localDate,
        p_window_start: c.windowStart,
        p_window_end: c.windowEnd,
        p_summary: c.summary,
      })
      if (error) throw new Error(`claim_activity_digest: ${error.message}`)
      return data === true
    },
    async release(itineraryId, localDate) {
      await admin.rpc("release_activity_digest", { p_itinerary_id: itineraryId, p_local_date: localDate })
    },
    send: (p) => sendActivityDigestEmail(p),
  }
}

export function sendActivityDigests(admin: SupabaseClient, now = new Date()): Promise<DigestResult> {
  return runActivityDigest(supabaseDigestDeps(admin), now, APP_URL)
}
