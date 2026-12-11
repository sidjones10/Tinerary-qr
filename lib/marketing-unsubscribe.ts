/**
 * One-click unsubscribe for marketing emails (story 47).
 *
 * Each marketing email carries a link signed for its recipient, so anyone who
 * has the email can turn marketing emails off for that person without signing
 * in, and nobody can turn them off for someone else by guessing.
 *
 *   footer link     GET  /unsubscribe?u=<user id>&t=<token>     (a page)
 *   mail clients    POST /api/unsubscribe?u=<user id>&t=<token> (RFC 8058)
 */
import { createHmac, timingSafeEqual } from "crypto"

// Same rule as lib/email-notifications.ts. Kept here so the unsubscribe
// route does not load the email sender.
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

/**
 * UNSUBSCRIBE_SECRET if set, else the service role key (already a server-only
 * secret). Only an HMAC of it ever leaves the server.
 */
function secret(): string {
  const s = process.env.UNSUBSCRIBE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error("no secret to sign unsubscribe links with")
  return s
}

export function unsubscribeToken(userId: string): string {
  return createHmac("sha256", secret()).update(`marketing-unsubscribe:v1:${userId}`).digest("base64url")
}

export function verifyUnsubscribeToken(
  userId: string | null | undefined,
  token: string | null | undefined,
): boolean {
  if (!userId || !token) return false
  let expected: Buffer
  try {
    expected = Buffer.from(unsubscribeToken(userId))
  } catch {
    return false
  }
  const given = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

function query(userId: string): string {
  return `u=${encodeURIComponent(userId)}&t=${encodeURIComponent(unsubscribeToken(userId))}`
}

/** The link in the footer. Opening it unsubscribes; no button to press. */
export function unsubscribeUrl(userId: string): string {
  return `${APP_URL}/unsubscribe?${query(userId)}`
}

/** The List-Unsubscribe header target. Mail clients POST to it. */
export function oneClickUnsubscribeUrl(userId: string): string {
  return `${APP_URL}/api/unsubscribe?${query(userId)}`
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/**
 * Turn marketing emails off for this person and keep a consent record.
 * Pass the service role client: the visitor is not signed in.
 */
export async function unsubscribeFromMarketing(db: Db, userId: string): Promise<boolean> {
  const { error } = await db.from("profiles").update({ marketing_consent: false }).eq("id", userId)
  if (error) {
    console.error("unsubscribe failed:", error.message)
    return false
  }
  try {
    await db.from("consent_records").insert([
      {
        user_id: userId,
        consent_type: "marketing",
        consent_version: "1.0.0",
        consent_given: false,
      },
    ])
  } catch (err) {
    // The switch is off either way; the record is a nice-to-have.
    console.error("unsubscribe consent record failed:", err)
  }
  return true
}
