import { createClient } from "@/lib/supabase/client"

/**
 * Story 118: co-hosts. The owner hands the stops to people going with them.
 * A co-host needs an account; someone who gave just a first name can't edit.
 * The rules are the database's (migration 145).
 */

export const COHOST_COPY = {
  heading: "co-hosts",
  line: "a co-host can add and change stops. nothing else.",
  add: "add a co-host",
  emailLine: "or by email. they get the plan’s link and sign in to edit.",
  noPeople: "nobody on the plan has an account yet. someone who gave just a first name can’t edit, so add them by email.",
  waiting: "hasn’t signed in yet",
  /** On the plan, for the co-host. */
  you: "you’re a co-host. add stops, or change the ones here.",
  edit: "edit stops",
  editor: "you can add and change stops, and delete the ones you added.",
  signIn: "sign in to edit",
  ended: "you’re not a co-host on this plan any more, so this wasn’t saved. the stops you added are still there.",
} as const

/** Marks the plan's link in a co-host's email, so the page can offer to sign them in. */
export const COHOST_PARAM = "cohost"

export const cohostLine = (owner: string): string => `${owner} made you a co-host. sign in to edit.`

/** Where a co-host edits a plan's stops. */
export const stopsHref = (tripId: string): string => `/start/stops?plan=${encodeURIComponent(tripId)}`

export interface CohostPerson {
  userId: string
  firstName: string
  /** Only when two people here share a first name. */
  username: string | null
}

export interface PlanCohosts {
  cohosts: CohostPerson[]
  /** Picked by email, not signed in yet. */
  waiting: { id: string; email: string }[]
  /** People on the plan with an account who could be picked. */
  people: CohostPerson[]
}

export function toPlanCohosts(data: any): PlanCohosts | null {
  if (!data || typeof data !== "object") return null
  const rows = (list: unknown): any[] => (Array.isArray(list) ? list.filter((r) => r && typeof r === "object") : [])
  const all = [...rows(data.cohosts), ...rows(data.people)].map((r) => String(r.first_name ?? "").toLowerCase())
  const person = (r: any): CohostPerson => {
    const firstName = String(r.first_name || "someone")
    const shared = all.filter((n) => n === firstName.toLowerCase()).length > 1
    return { userId: String(r.user_id), firstName, username: shared && r.username ? String(r.username) : null }
  }
  return {
    cohosts: rows(data.cohosts).map(person),
    waiting: rows(data.waiting).map((r) => ({ id: String(r.id), email: String(r.email) })),
    people: rows(data.people).map(person),
  }
}

/** The owner's list. Null for anyone else, and before the database has the function. */
export async function fetchPlanCohosts(tripId: string): Promise<PlanCohosts | null> {
  const { data, error } = await createClient().rpc("plan_cohosts", { p_itinerary_id: tripId })
  return error ? null : toPlanCohosts(data)
}

async function done(call: PromiseLike<{ data: unknown; error: unknown }>): Promise<void> {
  const { data, error } = await call
  if (error || data !== true) throw new Error("not saved")
}

export const addCohost = (tripId: string, userId: string) => done(createClient().rpc("cohost_add", { p_itinerary_id: tripId, p_user_id: userId }))
export const removeCohost = (tripId: string, userId: string) => done(createClient().rpc("cohost_remove", { p_itinerary_id: tripId, p_user_id: userId }))
export const cancelCohostInvite = (id: string) => done(createClient().rpc("cohost_invite_cancel", { p_id: id }))

export type CohostEmailProblem = "email" | "own" | "full" | "busy" | "network" | "dots" | "other"

export function cohostEmailText(problem: CohostEmailProblem): string {
  switch (problem) {
    case "email":
    case "dots":
      return "that doesn’t look like an email address. check it and try again."
    case "own":
      return "that’s your own address. this plan is already yours."
    case "full":
      return "20 people are already waiting on this plan. remove one first."
    case "busy":
      return "that’s a lot of emails at once. try again in an hour."
    default:
      return "that didn’t send. try again."
  }
}

/** sent is false when they were added but the email didn't go. */
export async function inviteCohost(tripId: string, email: string): Promise<{ ok: true; sent: boolean } | { ok: false; problem: CohostEmailProblem }> {
  try {
    const res = await fetch("/api/cohosts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId: tripId, email }),
    })
    const body = await res.json()
    return body?.ok ? { ok: true, sent: body.sent === true } : { ok: false, problem: body?.problem ?? "other" }
  } catch {
    return { ok: false, problem: "other" }
  }
}

/** By stop: who added it, and (for the owner) who changed it last. */
export type StopCredits = Record<string, { addedBy: string | null; editedBy: string | null }>

/** plan_stop_credits() rows. The database decides who sees a name. */
export function creditMap(data: unknown): StopCredits {
  const out: StopCredits = {}
  for (const row of Array.isArray(data) ? data : []) {
    if (row?.activity_id) out[String(row.activity_id)] = { addedBy: row.added_by || null, editedBy: row.edited_by || null }
  }
  return out
}

/** "added by maya", "edited by jordan", "added by maya · edited by jordan", or null. */
export function creditLine(credit: StopCredits[string] | undefined): string | null {
  if (!credit) return null
  return [credit.addedBy && `added by ${credit.addedBy}`, credit.editedBy && `edited by ${credit.editedBy}`].filter(Boolean).join(" · ") || null
}

/** Takes up any plan this person was made a co-host of by email. Returns how many. */
export async function claimCohostInvites(): Promise<number> {
  const { data, error } = await createClient().rpc("cohost_invites_claim")
  return error ? 0 : Number(data) || 0
}
