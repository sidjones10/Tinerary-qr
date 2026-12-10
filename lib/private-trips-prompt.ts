import { createClient } from "@/lib/supabase/client"

/**
 * The one-time question for people whose trips were on discover under a
 * followers-only or private profile. When the profile setting was retired
 * those trips became private; each owner is asked once whether to make them
 * public. Either answer closes the question for good.
 */
export interface PrivateTripsPrompt {
  trips: number
  events: number
}

/** Splits the recorded rows into trips and events. Anything that is not an event counts as a trip. */
export function countMigrated(rows: { kind?: string | null }[]): PrivateTripsPrompt {
  const events = rows.filter((row) => row.kind === "event").length
  return { trips: rows.length - events, events }
}

function noun(prompt: PrivateTripsPrompt): string {
  if (prompt.trips > 0 && prompt.events > 0) return "trips and events"
  if (prompt.events > 0) return "events"
  return "trips"
}

/** "9 of your trips are private. make them public?" */
export function privateTripsQuestion(prompt: PrivateTripsPrompt): string {
  const count = prompt.trips + prompt.events
  return count === 1
    ? `1 of your ${noun(prompt)} is private. make it public?`
    : `${count} of your ${noun(prompt)} are private. make them public?`
}

export const PRIVATE_TRIPS_WHY =
  "profile privacy is gone: each trip and event is now private or public. what you had on discover is private until you say."
export const PRIVATE_TRIPS_WARNING = "public means strangers can find and steal what you made. a link you already shared works either way."
export const PRIVATE_TRIPS_YES = "make them public"
export const PRIVATE_TRIPS_NO = "keep them private"

/** The two answers, worded for one ("it") or several ("them"). */
export function privateTripsAnswers(prompt: PrivateTripsPrompt): { yes: string; no: string } {
  return prompt.trips + prompt.events === 1
    ? { yes: "make it public", no: "keep it private" }
    : { yes: PRIVATE_TRIPS_YES, no: PRIVATE_TRIPS_NO }
}
export const PRIVATE_TRIPS_FAILED = "that didn’t save. check your connection and try again."

/** What is still waiting for this person's answer, or null when there is nothing to ask. */
export async function fetchPrivateTripsPrompt(userId: string): Promise<PrivateTripsPrompt | null> {
  const supabase = createClient()
  const { data: waiting } = await supabase
    .from("trip_visibility_migration")
    .select("itinerary_id")
    .eq("user_id", userId)
    .is("answered_at", null)
  const ids = (waiting ?? []).map((row: any) => row.itinerary_id)
  if (ids.length === 0) return null
  const { data: trips } = await supabase.from("itineraries").select("id, kind").in("id", ids)
  // A recorded trip that has since been deleted is not asked about.
  return trips && trips.length > 0 ? countMigrated(trips) : null
}

/** Stores the answer. Only "make them public" changes any trip. Throws when it did not save. */
export async function answerPrivateTripsPrompt(makePublic: boolean): Promise<void> {
  const { error } = await createClient().rpc("answer_private_trips_prompt", { p_make_public: makePublic })
  if (error) throw error
}
