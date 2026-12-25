/**
 * One-click unsubscribe for marketing emails (story 47).
 *
 * Each marketing email carries a link signed for its recipient, so anyone who
 * has the email can turn marketing emails off for that person without signing
 * in, and nobody can turn them off for someone else by guessing.
 *
 *   footer link     GET  /unsubscribe?u=<user id>&t=<token>     (a page)
 *   mail clients    POST /api/unsubscribe?u=<user id>&t=<token> (RFC 8058)
 *
 * The one-question email (story 115) carries two more links, signed the same
 * way but for a different purpose, so an unsubscribe link can never say yes:
 *
 *   its buttons     GET  /marketing-emails?u=<user id>&t=<token>&answer=yes|no
 */
import { createHmac, timingSafeEqual } from "crypto"
import { LEGAL_VERSION } from "@/lib/legal/meta"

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

type Purpose = "marketing-unsubscribe" | "marketing-answer"

function sign(purpose: Purpose, userId: string): string {
  return createHmac("sha256", secret()).update(`${purpose}:v1:${userId}`).digest("base64url")
}

function verify(purpose: Purpose, userId: string | null | undefined, token: string | null | undefined): boolean {
  if (!userId || !token) return false
  let expected: Buffer
  try {
    expected = Buffer.from(sign(purpose, userId))
  } catch {
    return false
  }
  const given = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export function unsubscribeToken(userId: string): string {
  return sign("marketing-unsubscribe", userId)
}

export function verifyUnsubscribeToken(userId: string | null | undefined, token: string | null | undefined): boolean {
  return verify("marketing-unsubscribe", userId, token)
}

export function verifyAnswerToken(userId: string | null | undefined, token: string | null | undefined): boolean {
  return verify("marketing-answer", userId, token)
}

export type MarketingAnswer = "yes" | "no"

export function isMarketingAnswer(value: unknown): value is MarketingAnswer {
  return value === "yes" || value === "no"
}

/** A button in the one-question email. */
export function answerUrl(userId: string, answer: MarketingAnswer): string {
  return `${APP_URL}/marketing-emails?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(sign("marketing-answer", userId))}&answer=${answer}`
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
 * Save someone's answer and keep the record of it (story 115), in one go in
 * the database. Pass the service role client: the visitor is not signed in.
 */
export async function saveMarketingAnswer(db: Db, userId: string, answer: MarketingAnswer): Promise<boolean> {
  const { data, error } = await db.rpc("set_marketing_choice", {
    p_user_id: userId,
    p_choice: answer,
    p_version: LEGAL_VERSION,
  })
  if (error) console.error("saving a marketing answer failed:", error.message)
  return !error && data === true
}

/** Unsubscribing is a "no". */
export async function unsubscribeFromMarketing(db: Db, userId: string): Promise<boolean> {
  return saveMarketingAnswer(db, userId, "no")
}
