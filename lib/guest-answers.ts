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

/**
 * Story 91: one answer on the plan, as its owner sees it: a guest's (first
 * name only) or an account's. held: waiting for the owner's ok.
 */
export interface PlanAnswer {
  kind: "guest" | "account"
  id: string
  first_name: string
  response: TripAnswer
  held: boolean
  possibleDuplicate: boolean
  /** False: answered before the share link was needed, on a plan on discover. Kept, but not on the plan. */
  counts: boolean
}

export function toPlanAnswers(data: unknown): PlanAnswer[] {
  if (!Array.isArray(data)) return []
  return data
    .filter((r) => r && typeof r === "object" && typeof r.id === "string")
    .map((r) => ({
      kind: r.kind === "account" ? "account" : "guest",
      id: r.id as string,
      first_name: String(r.first_name ?? ""),
      response: r.response === "maybe" || r.response === "no" ? r.response : "going",
      held: r.held === true,
      possibleDuplicate: r.possible_duplicate === true,
      counts: r.counts !== false,
    }))
}

/** The owner's list of every answer. Empty for anyone else. */
export async function fetchPlanAnswers(tripId: string): Promise<PlanAnswer[]> {
  const { data, error } = await createClient().rpc("trip_answers", { p_itinerary_id: tripId })
  if (error) return []
  return toPlanAnswers(data)
}

/** Takes the person off the plan, unless they co-host it: then only their answer goes. The answer itself is kept. */
export async function removePlanAnswer(answer: Pick<PlanAnswer, "kind" | "id">): Promise<void> {
  const { data, error } = await createClient().rpc("trip_answer_remove", { p_kind: answer.kind, p_id: answer.id })
  if (error || data !== true) throw new Error("not removed")
}

/** The owner's ok: this person now sees addresses and notes. */
export async function approvePlanAnswer(answer: Pick<PlanAnswer, "kind" | "id">): Promise<void> {
  const { data, error } = await createClient().rpc("trip_answer_approve", { p_kind: answer.kind, p_id: answer.id })
  if (error || data !== true) throw new Error("not approved")
}

/** "ask me before a new person sees details". */
export async function setAskFirst(tripId: string, on: boolean): Promise<void> {
  const { error } = await createClient().rpc("trip_set_ask_first", { p_itinerary_id: tripId, p_on: on })
  if (error) throw new Error("not changed")
}

/** "2 answers use the same name …", over every answer in the list. */
export function planDuplicateNote(answers: PlanAnswer[]): string {
  const n = answers.filter((a) => a.possibleDuplicate).length
  if (n === 0) return ""
  return `${n} answers use the same name from different devices. both are kept; remove one if it’s the same person.`
}
