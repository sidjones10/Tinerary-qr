/**
 * Story 91: what plan_access() says about the person looking at a plan.
 *
 *   role        owner | group (on the plan) | visitor (public view)
 *   on_plan     sees addresses, notes, names, photos, packing, expenses
 *   can_answer  may say "i'm in / maybe / can't": holds the share link, the
 *               owner added them, or their answer already counts
 *   held        their answer waits for the owner's ok
 *   cohost      may add and change stops (story 118)
 */
export interface PlanAccess {
  role: "owner" | "group" | "visitor"
  on_plan: boolean
  can_answer: boolean
  held: boolean
  cohost: boolean
}

/** Anything the database did not say counts as the public view. */
export function toPlanAccess(data: unknown): PlanAccess {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  const role = d.role === "owner" || d.role === "group" ? d.role : "visitor"
  return {
    role,
    on_plan: d.on_plan === true,
    can_answer: d.can_answer === true,
    held: d.held === true,
    cohost: d.cohost === true,
  }
}
