/**
 * Bulk email (story 77): the rules that keep a send to everyone from
 * happening by accident. Shared by /api/admin/bulk-email and the admin page.
 *
 * Only marketing templates can go to everyone, and only to people with
 * marketing emails on, minus any address on the suppression list (story 50:
 * it bounced for good, bounced repeatedly, or marked us as spam). A real send needs a test to the admin first and the recipient count
 * typed back exactly.
 */

import {
  MARKETING_TEMPLATES,
  isMarketingTemplate,
  isOneQuestion,
  type MarketingTemplate,
} from "@/lib/marketing-emails"
import { NOTICE_TEMPLATES, isNoticeTemplate, type NoticeTemplate } from "@/lib/notice-emails"
import { confirmationMatches, bulkSendReady } from "@/lib/bulk-email-gate"
import { loadSuppressedSet } from "@/lib/email-suppression"
import { LEGAL_VERSION } from "@/lib/legal/meta"

export { confirmationMatches, bulkSendReady }

/**
 * What can go to everyone: marketing emails (story 47, only to people with
 * marketing on) and service notices (story 104, to every account that
 * hasn't already agreed to the current terms).
 */
export const BULK_TEMPLATES = { ...MARKETING_TEMPLATES, ...NOTICE_TEMPLATES }

export type BulkTemplate = MarketingTemplate | NoticeTemplate

export function isBulkTemplate(value: unknown): value is BulkTemplate {
  return isMarketingTemplate(value) || isNoticeTemplate(value)
}

/** Who a template goes to. */
export type BulkAudience = "marketing" | "never_asked" | "every_account"

export function audienceFor(template: BulkTemplate): BulkAudience {
  if (isNoticeTemplate(template)) return "every_account"
  return isOneQuestion(template) ? "never_asked" : "marketing"
}

/** A test to the admin's own inbox must have happened within this window. */
export const TEST_SEND_WINDOW_MS = 2 * 60 * 60 * 1000

/** Refuse to send if the audience is bigger than we can load in one go. */
export const MAX_BULK_RECIPIENTS = 5000

export interface BulkRecipient {
  id: string
  email: string
  name: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

interface ProfileRow {
  id: string
  email: string | null
  name: string | null
  username: string | null
  tos_version?: string | null
}

/** Our own test accounts: qa-test-* addresses, and .invalid, which can't receive mail. */
const TEST_ADDRESS = /^qa-test-|\.invalid$/i

/**
 * Who a "terms changed" notice is for: people who agreed to an earlier version.
 * Anyone who joined under the current version has already agreed to it.
 */
function needsNotice(row: ProfileRow): boolean {
  return row.tos_version !== LEGAL_VERSION && !TEST_ADDRESS.test((row.email || "").trim())
}

/** The version between 19 and 24 Dec 2026, with the minimum age still 13. It never took effect. */
const SHORT_LIVED_VERSIONS = ["2.0.0", "2.1.0"]

/**
 * Nearly everyone who joined under 2.0.0 or 2.1.0 is a fake sign-up (20 Dec 2026
 * onward) that never confirmed its address. Real people among them agreed to
 * older words, so they are told; an address nobody confirmed is not.
 */
async function dropFakeSignUps(db: Db, rows: ProfileRow[]): Promise<ProfileRow[]> {
  const keep = await Promise.all(
    rows.map(async (row) => {
      if (!SHORT_LIVED_VERSIONS.includes(row.tos_version ?? "")) return true
      const { data, error } = await db.auth.admin.getUserById(row.id)
      if (error) throw new Error(error.message)
      return !!data?.user?.email_confirmed_at && data.user.app_metadata?.email_unverified !== true
    }),
  )
  return rows.filter((_, i) => keep[i])
}

/**
 * Drop rows with no email, suppressed addresses and duplicate addresses
 * (compared case-insensitively). Keeps the first row for each address.
 */
export function filterRecipients(rows: ProfileRow[], suppressed: Set<string>): BulkRecipient[] {
  const seen = new Set<string>()
  const out: BulkRecipient[] = []
  for (const r of rows) {
    if (!r.email) continue
    const key = r.email.trim().toLowerCase()
    if (!key || suppressed.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push({ id: r.id, email: r.email, name: r.name || r.username || null })
  }
  return out
}

/**
 * Everyone a bulk send would reach right now: marketing emails on, has an
 * email, not suppressed. Returns how many were left out as suppressed.
 */
const PAGE = 1000

/**
 * Read every row of a query, a page at a time. Supabase caps a single read
 * (1000 rows by default), so one read could silently miss people.
 */
async function readAll<T>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  cap: number,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from <= cap; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = data || []
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

/** Everyone a bulk email would go to. Pass the service role client: real addresses are needed to send. */
export async function loadBulkRecipients(
  db: Db,
  audience: BulkAudience = "marketing",
): Promise<{ recipients: BulkRecipient[]; suppressed: number; tooMany: boolean }> {
  const rows = await readAll<ProfileRow>(
    (from, to) => {
      // `db` is the service role client: admin_profiles masks addresses.
      if (audience !== "every_account") {
        // Story 115: by their one saved answer, and only confirmed addresses.
        return db.rpc("marketing_recipients", { p_choice: audience === "marketing" ? "yes" : "not asked" }).range(from, to)
      }
      // Service role: real addresses.
      return db
        .from("profiles")
        .select("id, email, name, username, tos_version")
        .not("email", "is", null)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    },
    MAX_BULK_RECIPIENTS,
  )
  const all = audience === "every_account" ? await dropFakeSignUps(db, rows.filter(needsNotice)) : rows

  // Story 50: the one suppression list every send checks.
  const suppressed = await loadSuppressedSet(db)
  const recipients = filterRecipients(all, suppressed)
  const withEmail = new Set(all.filter((r) => r.email).map((r) => r.email!.trim().toLowerCase()))
  const suppressedCount = [...withEmail].filter((e) => suppressed.has(e)).length
  return { recipients, suppressed: suppressedCount, tooMany: rows.length > MAX_BULK_RECIPIENTS }
}

/** Has this admin sent themselves a test of this template recently? */
export async function hasRecentTest(
  db: Db,
  actorId: string,
  template: BulkTemplate,
): Promise<boolean> {
  const since = new Date(Date.now() - TEST_SEND_WINDOW_MS).toISOString()
  const { data, error } = await db
    .from("admin_audit_logs")
    .select("id")
    .eq("actor_id", actorId)
    .eq("action", "bulk_email_test")
    .eq("metadata->>template", template)
    .gte("created_at", since)
    .limit(1)
  if (error) return false
  return Array.isArray(data) && data.length > 0
}
