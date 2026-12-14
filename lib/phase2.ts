/**
 * Phase 2 Feature Flag
 *
 * Set to `true` to enable Phase 2 features for all users.
 * When `false`, Phase 2 pages are hidden from normal users but still
 * accessible to admins (determined by the same admin check used in
 * the admin dashboard: email list + profiles.is_admin / role).
 *
 * Phase 2 features: Pricing, Mentions, Deals, Business pages
 * & toggles, Creator pages & toggles, Transactions, Affiliate.
 */
export const PHASE_2_ENABLED = false

/** Routes that are gated behind the Phase 2 flag. */
export const PHASE_2_ROUTES = [
  "/deals",
  "/business",
  "/business-profile",
  "/business-onboarding",
  "/business-analytics",
  "/creator",
  "/creators",
  "/transactions",
  "/affiliate",
  "/mentions",
  "/pricing",
  // Story 104: a promotion page offers a priced booking; nothing on tinerary is for sale today.
  "/promotion",
]

/** Returns true if the given path is a Phase 2 route. */
export function isPhase2Route(path: string): boolean {
  return PHASE_2_ROUTES.some((route) => path.startsWith(route))
}

/**
 * Deals on the explore page. Off by default. Even when on, the deals section
 * draws only real, unexpired deals from a real business; with none, it
 * draws nothing. There are no sample deals.
 */
export const DEALS_ENABLED = false
