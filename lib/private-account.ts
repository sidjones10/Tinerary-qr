import { createClient } from "@/lib/supabase/client"

/**
 * Story 62: one account-level setting, "private account", off by default.
 * Off: new trips and events start public. On: they start private, and the
 * profile lists nothing to other people. The per-trip choice always wins.
 *
 * Switching it on asks what to do with plans already on discover; it never
 * changes them silently.
 */

export const PRIVATE_ACCOUNT_LABEL = "private account"
export const PRIVATE_ACCOUNT_DETAIL = "new trips and events start private, and your profile lists nothing to other people."
export const PRIVATE_ACCOUNT_FAILED = "that didn’t save. check your connection and try again."

export interface PublicPlans {
  trips: number
  events: number
}

function noun(plans: PublicPlans): string {
  if (plans.trips > 0 && plans.events > 0) return "trips and events"
  if (plans.events > 0) return "events"
  return "trips"
}

/** "3 of your trips are public. make them private?" */
export function privateAccountQuestion(plans: PublicPlans): string {
  const count = plans.trips + plans.events
  return count === 1
    ? `1 of your ${noun(plans)} is public. make it private?`
    : `${count} of your ${noun(plans)} are public. make them private?`
}

export function privateAccountAnswers(plans: PublicPlans): { yes: string; no: string } {
  return plans.trips + plans.events === 1
    ? { yes: "make it private", no: "keep it public" }
    : { yes: "make them private", no: "keep them public" }
}

/** Whether this account is private. False when it can't be read: public is the default. */
export async function fetchPrivateAccount(userId: string, client: { rpc: (...args: any[]) => any } = createClient()): Promise<boolean> {
  // Before migration 127 is live the function is missing: every account is public.
  const { data, error } = await client.rpc("account_is_private", { p_user_id: userId })
  return !error && data === true
}

/** Their own plans on discover right now, split into trips and events. */
export async function fetchPublicPlans(userId: string): Promise<PublicPlans> {
  const { data, error } = await createClient()
    .from("itineraries")
    .select("id, kind")
    .eq("user_id", userId)
    .eq("is_public", true)
    .eq("show_on_discover", true)
  if (error) throw error
  const rows = (data ?? []) as { kind?: string | null }[]
  const events = rows.filter((r) => r.kind === "event").length
  return { trips: rows.length - events, events }
}

/** Saves the setting. Only `makePlansPrivate` changes any plan. Returns how many changed. */
export async function savePrivateAccount(on: boolean, makePlansPrivate = false): Promise<number> {
  const { data, error } = await createClient().rpc("set_private_account", {
    p_private: on,
    p_make_plans_private: on && makePlansPrivate,
  })
  if (error) throw error
  return typeof data === "number" ? data : 0
}
