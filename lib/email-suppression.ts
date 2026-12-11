/**
 * Story 50: stop emailing addresses that bounce or complain.
 *
 * One list, `email_suppressions` (migration 121), and one check every send
 * goes through (`sendEmail` in lib/email-notifications.ts, the bulk email
 * recipient list and the admin test email). An address lands on the list
 * after a hard bounce, a spam complaint, or REPEATED_BOUNCE_LIMIT bounces of
 * any kind. Adding it switches the person's marketing consent off (a
 * database trigger, so it holds whoever writes the row).
 *
 * Only password resets, sign-in links and security alerts still go to a
 * suppressed address: they are how someone gets back into their account.
 *
 * The bounce rules here are mirrored in SQL in migration 121's backfill;
 * __tests__/db/email-suppressions-db.test.ts checks both agree.
 */

/** Email types that still send to a suppressed address. */
export const SUPPRESSION_EXEMPT_TYPES = ["password_reset", "sign_in_link", "signin_alert"] as const

export function isSuppressionExempt(emailType: string): boolean {
  return (SUPPRESSION_EXEMPT_TYPES as readonly string[]).includes(emailType)
}

/** The error a held-back send throws; logEmail records it as status "suppressed". */
export const SUPPRESSED_ERROR = "not sent: this address bounced or marked us as spam before"

export class EmailSuppressedError extends Error {
  constructor() {
    super(SUPPRESSED_ERROR)
    this.name = "EmailSuppressedError"
  }
}

export type SuppressionReason = "hard_bounce" | "complaint" | "repeated_bounce"

/** Bounces of any kind (soft included) after which an address is suppressed. */
export const REPEATED_BOUNCE_LIMIT = 3

export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? "").trim().toLowerCase()
}

// A bounce is "hard" when the provider says so, or when the reason means the
// address can never work (the domain or mailbox doesn't exist). Resend
// reports a domain with no DNS as "Transient" after retrying for 14 hours,
// which is why the diagnostic text counts too.
export const HARD_BOUNCE_DIAGNOSTIC =
  /lookup dns|domain not found|no such domain|nxdomain|host not found|user unknown|no such user|does not exist|unknown recipient|recipient address rejected/i
const HARD_SUBTYPES = new Set(["suppressed", "onaccountsuppressionlist", "noemail"])

/** "hard" or "soft", from the `bounce` object Resend sends with email.bounced. */
export function classifyBounce(bounce: unknown): "hard" | "soft" {
  const b = (bounce && typeof bounce === "object" ? bounce : {}) as {
    type?: unknown
    subType?: unknown
    diagnosticCode?: unknown
  }
  if (String(b.type ?? "").toLowerCase() === "permanent") return "hard"
  if (HARD_SUBTYPES.has(String(b.subType ?? "").toLowerCase())) return "hard"
  if (HARD_BOUNCE_DIAGNOSTIC.test(JSON.stringify(b.diagnosticCode ?? ""))) return "hard"
  return "soft"
}

// A Supabase client, loosely typed: this runs with the service role.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

const PAGE = 1000

/** Which of these addresses are suppressed (normalized). Throws if the list can't be read. */
export async function suppressedAmong(db: Db, emails: Array<string | null | undefined>): Promise<Set<string>> {
  const wanted = [...new Set(emails.map(normalizeEmail).filter(Boolean))]
  if (wanted.length === 0) return new Set()
  const { data, error } = await db.from("email_suppressions").select("email").in("email", wanted)
  if (error) throw new Error(`couldn't check the suppression list: ${error.message}`)
  return new Set(((data ?? []) as { email: string }[]).map((r) => normalizeEmail(r.email)))
}

/** Every suppressed address (normalized), read a page at a time. */
export async function loadSuppressedSet(db: Db): Promise<Set<string>> {
  const out = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("email_suppressions")
      .select("email")
      .order("email", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`couldn't read the suppression list: ${error.message}`)
    const rows = (data ?? []) as { email: string }[]
    for (const r of rows) out.add(normalizeEmail(r.email))
    if (rows.length < PAGE) break
  }
  return out
}

/** Put an address on the list. Already there: nothing changes (the first reason stays). */
export async function suppressAddress(
  db: Db,
  email: string,
  reason: SuppressionReason,
  emailLogId?: string | null,
): Promise<void> {
  const key = normalizeEmail(email)
  if (!key) return
  const { error } = await db
    .from("email_suppressions")
    .upsert({ email: key, reason, email_log_id: emailLogId ?? null }, { onConflict: "email", ignoreDuplicates: true })
  if (error) throw new Error(`couldn't add to the suppression list: ${error.message}`)
}

/**
 * Called by the Resend webhook after it has recorded a bounce on the log
 * row. Suppresses the address on a hard bounce, or once it has bounced
 * REPEATED_BOUNCE_LIMIT times. Returns what it decided.
 */
export async function noteBounce(
  db: Db,
  resendId: string,
  bounce: unknown,
): Promise<SuppressionReason | null> {
  const { data: row } = await db
    .from("email_logs")
    .select("id, recipient_email")
    .eq("resend_id", resendId)
    .maybeSingle()
  const address = row?.recipient_email as string | undefined
  if (!address) return null

  if (classifyBounce(bounce) === "hard") {
    await suppressAddress(db, address, "hard_bounce", row.id)
    return "hard_bounce"
  }

  const { count } = await db
    .from("email_logs")
    .select("id", { count: "exact", head: true })
    .eq("recipient_email", address)
    .not("bounced_at", "is", null)
  if ((count ?? 0) >= REPEATED_BOUNCE_LIMIT) {
    await suppressAddress(db, address, "repeated_bounce", row.id)
    return "repeated_bounce"
  }
  return null
}

/** Called by the Resend webhook on a spam complaint. */
export async function noteComplaint(db: Db, resendId: string): Promise<SuppressionReason | null> {
  const { data: row } = await db
    .from("email_logs")
    .select("id, recipient_email")
    .eq("resend_id", resendId)
    .maybeSingle()
  const address = row?.recipient_email as string | undefined
  if (!address) return null
  await suppressAddress(db, address, "complaint", row.id)
  return "complaint"
}

/** Plain words for the admin list. */
export const SUPPRESSION_REASON_TEXT: Record<SuppressionReason, string> = {
  hard_bounce: "bounced: the address can't receive email",
  complaint: "marked our email as spam",
  repeated_bounce: `bounced ${REPEATED_BOUNCE_LIMIT} times`,
}
