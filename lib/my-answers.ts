import { knownGuestToken } from "@/lib/guest-identity"
import { shareLookups } from "@/lib/profile-name"
import { createClient } from "@/lib/supabase/client"

/** Callers this close together share one request. */
const SHARE_MS = 5000

/**
 * Story 120: one person, one answer. For someone signed in: any answer this
 * device gave as a guest becomes their account's, and any plan they were made
 * a co-host of by email is taken up, with them in. Run before asking "are you
 * in?". Returns how many plans changed, 0 when it didn't work (the next page
 * tries again).
 */
export const settleMyAnswers = shareLookups(async (_userId: string): Promise<number> => {
  try {
    const { data, error } = await createClient().rpc("my_answers_settle", { p_guest_token: knownGuestToken() })
    return error ? 0 : Number(data) || 0
  } catch {
    return 0
  }
}, SHARE_MS)
