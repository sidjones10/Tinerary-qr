import { createClient } from "@/lib/supabase/client"
import { homeCity, toOpening, type FirstScreen, type HomeCity, type Opening, type OpenOn } from "@/lib/first-screen"
import { getGuestToken } from "@/lib/guest-identity"
import { localToday } from "@/lib/trip-dates"

/** Where the app opens for the signed-in person. Null when it can't be known: home then, as before story 119. */
export async function fetchOpening(): Promise<Opening | null> {
  try {
    const { data, error } = await createClient().rpc("my_opening", { p_today: localToday() })
    return error ? null : toOpening(data)
  } catch {
    return null
  }
}

/** Their city, for discover's first card. */
export function cityFor(opening: Opening | null): HomeCity | null {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  return homeCity(opening, { timeZone, locale: navigator.language || "" })
}

/** Saves "open on". False when it didn't save. */
export async function saveOpenOn(userId: string, openOn: OpenOn): Promise<boolean> {
  try {
    const { error } = await createClient()
      .from("user_preferences")
      .upsert({ user_id: userId, open_on: openOn, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    return !error
  } catch {
    return false
  }
}

/** Counts an open by its first screen. Search engines aren't people. A failure is swallowed. */
export function logAppOpen(screen: FirstScreen): void {
  if (/bot|crawl|spider|slurp|preview/i.test(navigator.userAgent)) return
  try {
    void createClient()
      .rpc("log_app_open", { p_screen: screen, p_visitor_id: getGuestToken() })
      .then(
        () => undefined,
        () => undefined,
      )
  } catch {
    // ignore
  }
}
