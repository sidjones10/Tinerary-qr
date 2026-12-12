/**
 * Links in emails (story 41). Every link points at tinerary.com, and a trip
 * or event is always its short /p/ link, never /event/<id>.
 */
import { tripUrl } from "@/lib/trip-link"

// www is the canonical host; the bare domain redirects to it.
export const EMAIL_ORIGIN = (process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com").replace(/\/$/, "")

/** Where marketing and welcome buttons send people to start something. */
export const START_URL = `${EMAIL_ORIGIN}/start`

/** The /p/ link for a plan whose slug you already have. */
export function planUrl(plan: { id: string; slug?: string | null }): string {
  return tripUrl(plan, EMAIL_ORIGIN)
}

/**
 * A plan's share link token (story 89), read with the service role: emails to
 * people on the plan and invitations carry the share link, which never
 * changes. Null when it can't be read; callers fall back to the readable link.
 */
export async function shareTokenFor(itineraryId: string): Promise<string | null> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) return null
    const { createClient } = await import("@supabase/supabase-js")
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await admin.rpc("trip_share_tokens", { p_itinerary_ids: [itineraryId] })
    if (error || !Array.isArray(data)) return null
    const row = data.find((r: { itinerary_id?: string }) => r?.itinerary_id === itineraryId) as { token?: unknown } | undefined
    return typeof row?.token === "string" ? row.token : null
  } catch (err) {
    console.error("shareTokenFor: lookup failed", err)
    return null
  }
}

/**
 * The /p/ link for a plan known only by id. Reads its slug with the service
 * role (emails are sent from the server). Falls back to /event/<id>, which
 * redirects to the same page, only if the lookup fails.
 */
export async function planLink(itineraryId: string): Promise<string> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (supabaseUrl && serviceKey) {
      const { createClient } = await import("@supabase/supabase-js")
      const admin = createClient(supabaseUrl, serviceKey)
      const { data } = await admin.from("itineraries").select("slug").eq("id", itineraryId).maybeSingle()
      if (data?.slug) return planUrl({ id: itineraryId, slug: data.slug as string })
    }
  } catch (err) {
    console.error("planLink: slug lookup failed", err)
  }
  return planUrl({ id: itineraryId })
}
