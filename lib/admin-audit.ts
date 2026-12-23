/**
 * Story 79: one way to write the admin audit log, and one list of what the
 * actions are called.
 *
 * Every entry lands in `admin_audit_logs` (actor_id, action, target_id,
 * metadata). metadata holds `target_type`, `target_label` (a username or a
 * trip title, as it was at the time), `before` / `after` where something
 * changed, and anything else worth keeping (a reason, a count, a subject).
 *
 * Writes come from three places, all with this shape:
 *   - admin API routes, through logAdminAction() (or writeAuditLog/recordAuditLog
 *     in lib/audit-log.ts with the same metadata);
 *   - the admin pages, for things only the browser sees (signing in to admin,
 *     opening a user), through POST /api/admin/audit-log, limited to
 *     CLIENT_REPORTED_ACTIONS and always recorded as the signed-in admin;
 *   - the database itself (migration 117), for changes an admin makes to
 *     profiles, trips and site content with their own session.
 *
 * Entries are never edited or deleted: there is no route for it, and
 * migration 117 makes the table refuse UPDATE and DELETE.
 */

import { recordAuditLog } from "@/lib/audit-log"

/** Plain, lowercase labels for the audit page. Keys are the stored action names. */
export const ADMIN_ACTION_LABELS = {
  admin_sign_in: "signed in to admin",
  user_viewed: "viewed a user",
  email_revealed: "revealed an email",
  user_edited: "edited a user",
  user_suspended: "suspended a user",
  user_unsuspended: "unsuspended a user",
  user_reset: "reset an account",
  user_deleted: "deleted a user",
  admin_granted: "gave admin to",
  admin_removed: "took admin away from",
  admin_view_as_changed: "changed the account type they view as",
  trip_edited: "edited a plan",
  trip_hidden_from_discover: "hid a plan from discover",
  trip_unhidden_from_discover: "put a plan back on discover",
  trip_featured: "featured a plan",
  trip_unfeatured: "unfeatured a plan",
  trip_made_private: "made a plan private",
  trip_made_public: "made a plan public",
  trip_deleted: "deleted a plan",
  cover_media_removed: "removed a plan's discover photos",
  settings_changed: "changed a site setting",
  homepage_featured_changed: "changed the plans featured on the homepage",
  send_email: "sent an email",
  test_email_sent: "sent a test email to themselves",
  bulk_email_test: "sent a bulk email test to themselves",
  bulk_email_dry_run: "ran a bulk email dry run",
  bulk_email_send: "sent a bulk email",
  bulk_email_send_result: "bulk email finished",
} as const

export type AdminAction = keyof typeof ADMIN_ACTION_LABELS

/** Old names already in the table, shown with the label of their new name. */
const ALIASES: Record<string, AdminAction> = {
  delete_user: "user_deleted",
}

export function actionLabel(action: string): string {
  const key = (ALIASES[action] ?? action) as AdminAction
  return ADMIN_ACTION_LABELS[key] ?? action.replace(/_/g, " ").toLowerCase()
}

/**
 * Actions an admin page may report for itself. Only things that happen in
 * the browser and change nothing; anything that changes data is written by
 * the route or the database that makes the change.
 */
export const CLIENT_REPORTED_ACTIONS: readonly AdminAction[] = ["admin_sign_in", "user_viewed"]

export type AuditTargetType = "user" | "trip" | "settings" | "email" | "email_log" | "waitlist"

export interface AdminActionInput {
  /** The admin who did it: always the signed-in user, never a value from the request body. */
  actorId: string
  action: AdminAction
  target?: { type: AuditTargetType; id?: string | null; label?: string | null }
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  /** Anything else worth keeping: a reason, a count, a subject. */
  details?: Record<string, unknown>
  /** For the client IP. */
  request?: Request
}

function clientIp(request?: Request): string | undefined {
  if (!request) return undefined
  const fwd = request.headers.get("x-forwarded-for")
  return (fwd ? fwd.split(",")[0].trim() : request.headers.get("x-real-ip")) || undefined
}

/**
 * Write one audit entry. Returns false if it could not be saved, so a route
 * that must not act off the record can refuse to go ahead.
 */
export async function logAdminAction(input: AdminActionInput): Promise<boolean> {
  const metadata: Record<string, unknown> = { ...(input.details ?? {}) }
  if (input.target?.type) metadata.target_type = input.target.type
  if (input.target?.label) metadata.target_label = input.target.label
  if (input.before) metadata.before = input.before
  if (input.after) metadata.after = input.after

  return recordAuditLog({
    actor_id: input.actorId,
    action: input.action,
    target_id: input.target?.id ?? undefined,
    metadata,
    ip_address: clientIp(input.request),
  })
}
