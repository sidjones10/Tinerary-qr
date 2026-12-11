import { createClient } from "@/lib/supabase/client"
import type { TripAnswer } from "@/lib/trip-page"

/** One answer given through the link with just a first name, as the organiser sees it. */
export interface GuestAnswer {
  id: string
  first_name: string
  response: TripAnswer
  /** Another device answered this plan with the same name. Both are kept. */
  possibleDuplicate: boolean
}

const LABEL: Record<TripAnswer, string> = { going: "in", maybe: "maybe", no: "can’t" }
export const answerLabel = (answer: TripAnswer): string => LABEL[answer]

export function toGuestAnswers(data: unknown): GuestAnswer[] {
  if (!Array.isArray(data)) return []
  return data
    .filter((r) => r && typeof r === "object" && typeof r.id === "string")
    .map((r) => ({
      id: r.id as string,
      first_name: String(r.first_name ?? ""),
      response: r.response === "maybe" || r.response === "no" ? r.response : "going",
      possibleDuplicate: r.possible_duplicate === true,
    }))
}

/** "2 answers use the same name" for the note above the list. Empty when none do. */
export function duplicateNote(answers: GuestAnswer[]): string {
  const n = answers.filter((a) => a.possibleDuplicate).length
  if (n === 0) return ""
  return `${n} answers use the same name from different devices. both are kept; remove one if it’s the same person.`
}

/** The organiser's list. Empty for anyone else, and before the database has the function. */
export async function fetchGuestAnswers(tripId: string): Promise<GuestAnswer[]> {
  const { data, error } = await createClient().rpc("trip_guest_answers", { p_itinerary_id: tripId })
  if (error) return []
  return toGuestAnswers(data)
}

export async function removeGuestAnswer(id: string): Promise<void> {
  const { data, error } = await createClient().rpc("guest_rsvp_remove", { p_id: id })
  if (error || data !== true) throw new Error("not removed")
}
