import { createClient } from "@/lib/supabase/client"
import { toHomeDraft, toHomePlan, type HomeDraft, type HomePlan } from "@/lib/home"
import type { TripAnswer } from "@/lib/trip-page"

/** Everything the signed-in person owns or was invited to. */
export async function fetchHomePlans(): Promise<HomePlan[]> {
  const { data, error } = await createClient().rpc("home_plans")
  if (error) throw error
  return (data ?? []).map(toHomePlan)
}

/** Their drafts, most recently edited first. A sent draft is kept but is no longer a draft. */
export async function fetchHomeDrafts(userId: string): Promise<HomeDraft[]> {
  const { data, error } = await createClient()
    .from("drafts")
    .select("*")
    .eq("user_id", userId)
    .not("is_published", "is", true)
    .order("updated_at", { ascending: false })
  if (error) throw error
  const now = new Date()
  return (data ?? []).map((row: any) => toHomeDraft(row, now))
}

/** Deletes one draft for good. Throws when nothing was deleted. */
export async function deleteHomeDraft(userId: string, id: string): Promise<void> {
  const { data, error } = await createClient().from("drafts").delete().eq("id", id).eq("user_id", userId).select("id")
  if (error) throw error
  if (!data || data.length === 0) throw new Error("not deleted")
}

/** The name the page greets them by. */
export async function fetchHomeName(userId: string): Promise<string> {
  const { data } = await createClient().from("profiles").select("name, username").eq("id", userId).maybeSingle()
  return (data?.name || data?.username || "").trim()
}

const ACCOUNT_STATUS: Record<TripAnswer, string> = { going: "accepted", maybe: "tentative", no: "declined" }

/**
 * Saves an answer to an invitation: the same call the trip page makes.
 * Returns "" when it saved, or the words to show when it did not.
 */
export async function answerInvitation(tripId: string, answer: TripAnswer): Promise<string> {
  try {
    const { data, error } = await createClient().rpc("rsvp_to_event", {
      p_itinerary_id: tripId,
      p_response: ACCOUNT_STATUS[answer],
      p_note: null,
      p_guest_count: 1,
    })
    if (error) return "that didn’t save. check your connection and try again."
    if (!data?.success) return "this one isn’t taking answers right now."
    return ""
  } catch {
    return "that didn’t save. check your connection and try again."
  }
}
