import { createClient } from "@/lib/supabase/client"
import type { HomeKind } from "@/lib/home"
import { draftHref } from "@/lib/start-flow"
import { tripPath } from "@/lib/trip-link"

/**
 * Story 117: the plan someone started and left. Home shows the one left
 * longest, says what is missing and opens it right there. Which plan counts is
 * decided in the database (migration 143); until that is applied there is
 * never one to show.
 */
export type SittingMissing = "stops" | "date" | "people"

export interface SittingPlan {
  id: string
  /** A draft, or a plan that is made and has a page of its own. */
  source: "draft" | "plan"
  slug: string | null
  title: string
  kind: HomeKind
  missing: SittingMissing
}

export const MISSING_LINE: Record<SittingMissing, string> = {
  stops: "no stops yet.",
  date: "no date yet.",
  people: "nobody’s on it yet.",
}

export const MISSING_BUTTON: Record<SittingMissing, string> = {
  stops: "add a stop",
  date: "add a date",
  people: "add people",
}

export const NOT_DOING = "not doing this one"

/** What follows the plan's title. A plan with its own page is no longer a draft. */
export function sittingTail(plan: Pick<SittingPlan, "source">): string {
  return plan.source === "draft" ? "is still a draft." : "is waiting on you."
}

/** The address parts that open a plan at what is missing. */
export const AT_PARAM = "at"
export const ADD_PARAM = "add"

export function parseMissing(value: unknown): SittingMissing | null {
  return value === "stops" || value === "date" || value === "people" ? value : null
}

/** Opens the plan where the missing part goes in. */
export function sittingHref(plan: Pick<SittingPlan, "id" | "source" | "slug" | "missing">): string {
  return plan.source === "draft" ? `${draftHref(plan.id)}&${AT_PARAM}=${plan.missing}` : `${tripPath(plan)}?${ADD_PARAM}=1`
}

export function toSittingPlan(data: unknown): SittingPlan | null {
  const row = Array.isArray(data) ? data[0] : null
  const missing = parseMissing(row?.missing)
  if (!row?.id || !row.title || !missing) return null
  return {
    id: row.id,
    source: row.source === "draft" ? "draft" : "plan",
    slug: row.slug ?? null,
    title: row.title,
    kind: row.kind === "trip" ? "trip" : "event",
    missing,
  }
}

/** The one plan to show on home, or null. Never throws: home works without it. */
export async function fetchSittingPlan(): Promise<SittingPlan | null> {
  try {
    const { data, error } = await createClient().rpc("my_sitting_plan")
    return error ? null : toSittingPlan(data)
  } catch {
    return null
  }
}

/** Their owner opened this draft or plan, so it isn't sitting. A failure is swallowed. */
export function notePlanOpened(id: string): void {
  try {
    void createClient()
      .rpc("note_plan_opened", { p_id: id })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}

/** Made with "just save it": having nobody on it is on purpose. Awaited, because the page is about to change. */
export async function noteJustSaved(tripId: string): Promise<void> {
  try {
    await createClient().rpc("note_just_saved", { p_itinerary_id: tripId })
  } catch {
    // ignore
  }
}
