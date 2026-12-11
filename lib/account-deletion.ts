/**
 * Story 36: one honest delete-account flow.
 *
 * What the code does, and so what the copy says:
 *   - "delete my account" calls request_account_deletion() (migration 116),
 *     which schedules deletion GRACE_DAYS out. Asking again keeps that date.
 *   - pg_cron runs delete_expired_accounts() every night at 02:00 UTC and
 *     deletes every account whose date has passed, with everything in it.
 *   - /api/cron/send-deletion-warnings emails WARNING_DAYS before the date.
 *   - Only the "keep my account" button (keep_my_account()) cancels.
 *     Signing in alone changes nothing.
 *   - Until the date the account and its plans stay as they are.
 */

export const GRACE_DAYS = 30
export const WARNING_DAYS = 7
export const KEEP_BUTTON = "keep my account"
export const DELETE_PHRASE = "delete my account"
export const keptText = "your account is staying. nothing will be deleted."

const clean = (s: string | null | undefined) => (s ?? "").trim().replace(/^@/, "").trim()

/** What the person types to confirm: their username, or a phrase when they have none. */
export function confirmWord(username: string | null | undefined): string {
  return clean(username) || DELETE_PHRASE
}

export function confirmMatches(typed: string, username: string | null | undefined): boolean {
  const want = confirmWord(username).toLowerCase()
  const got = clean(typed).toLowerCase().replace(/\s+/g, " ")
  return got.length > 0 && got === want
}

/** "sunday, january 10, 2027", in the viewer's time zone. */
export function deletionDateText(iso: string | Date, timeZone?: string): string {
  const d = typeof iso === "string" ? new Date(iso) : iso
  return d
    .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone })
    .toLowerCase()
}

export function deleteAsk(username: string | null | undefined, now: Date = new Date(), timeZone?: string) {
  const when = deletionDateText(new Date(now.getTime() + GRACE_DAYS * 86_400_000), timeZone)
  return {
    title: "delete your account?",
    body: [
      `your account, your trips and events, and your photos, comments and answers will be deleted for good on ${when}, ${GRACE_DAYS} days from today.`,
      `until then, sign in and press "${KEEP_BUTTON}" to stop it. signing in alone won't stop it.`,
      `we'll email you ${WARNING_DAYS} days before.`,
      "your plans stay up until that day, so people with your links can still open them.",
    ],
    confirmLabel: `type ${confirmWord(username)} to confirm`,
    yes: DELETE_PHRASE,
    no: "never mind",
  }
}

type DeletionColumns = {
  account_deleted_at?: string | null
  deletion_scheduled_for?: string | null
}

/** The pending deletion date, or null when nothing is pending. */
export function scheduledDeletion(profile: DeletionColumns | null | undefined, now: Date = new Date()): string | null {
  if (!profile?.account_deleted_at || !profile.deletion_scheduled_for) return null
  return new Date(profile.deletion_scheduled_for).getTime() > now.getTime() ? profile.deletion_scheduled_for : null
}

export function bannerText(iso: string, timeZone?: string): string {
  return `your account will be deleted on ${deletionDateText(iso, timeZone)}.`
}

/** One line under "delete your account" in settings. */
export const DELETE_SUMMARY = `your account is deleted ${GRACE_DAYS} days after you ask. until then you can stop it.`

export const SIGNED_OUT_LINE = `we'll sign you out now. to stop it, sign in and press "${KEEP_BUTTON}".`
