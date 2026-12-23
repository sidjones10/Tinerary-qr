import { isAdminPage } from "@/lib/admin-door"
import { PHASE_2_ENABLED, PHASE_2_ROUTES } from "@/lib/phase2"

/** Pages only a signed-in person may open. */
export const PROTECTED_ROUTES = ["/dashboard", "/profile", "/create", "/settings", "/my-events", "/saved"]

/**
 * True when the proxy has to know who is asking before it lets the page
 * through: a page that turns people away, or /auth, which sends a signed-in
 * person on. Every other page is sent without waiting on that answer.
 */
export function needsUser(path: string, phase2Enabled: boolean = PHASE_2_ENABLED): boolean {
  if (path === "/auth") return true
  if (isAdminPage(path)) return true
  if (PROTECTED_ROUTES.some((route) => path.startsWith(route))) return true
  return !phase2Enabled && PHASE_2_ROUTES.some((route) => path.startsWith(route))
}
