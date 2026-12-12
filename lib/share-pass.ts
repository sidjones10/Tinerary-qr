import { isShareToken } from "@/lib/trip-link"

/**
 * Story 91: opening a plan's share link is what puts a visitor on the plan.
 * The code from that link is kept on this device, per plan, and sent with
 * every read (p_share_token); the database checks it. A readable address,
 * ?share=1 or anything typed into a form is never a pass.
 */
const KEY = "tinerary_share_pass:"

/** Keep this plan's share link code on the device. Ignores anything that isn't one. */
export function rememberSharePass(tripId: string, token: string | null | undefined): void {
  if (!token || !isShareToken(token)) return
  try {
    localStorage.setItem(KEY + tripId, token.toLowerCase())
  } catch {
    // No storage: the page still has it for this visit.
  }
}

/** The share link code this device opened the plan with, if any. */
export function sharePass(tripId: string): string | null {
  try {
    const token = localStorage.getItem(KEY + tripId)
    return token && isShareToken(token) ? token : null
  } catch {
    return null
  }
}

/** This visit's code first (it works without storage), then the one kept. */
export function currentSharePass(tripId: string, fromAddress: string | null | undefined): string | null {
  if (fromAddress && isShareToken(fromAddress)) return fromAddress.toLowerCase()
  return sharePass(tripId)
}
