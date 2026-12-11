import type { SupabaseClient } from "@supabase/supabase-js"
import { writeAuditLog } from "@/lib/audit-log"
import type { AdminTripTarget, AdminUserTarget } from "@/lib/admin-actions"

/**
 * Story 78: shared pieces of the admin action routes. Writes go through the
 * service-role client (so story 79's database triggers don't log them a
 * second time) and every action is written to the audit log in the shape
 * story 79 reads: metadata { target_type, target_label, before, after, ... }.
 */

type Client = SupabaseClient<any, any, any>

export async function loadUserTarget(client: Client, id: string): Promise<AdminUserTarget | null> {
  const { data } = await client.from("profiles").select("id, name, username, is_admin, role").eq("id", id).maybeSingle()
  return (data as AdminUserTarget | null) ?? null
}

export async function loadTripTarget(client: Client, id: string): Promise<(AdminTripTarget & { user_id: string | null }) | null> {
  const { data } = await client
    .from("itineraries")
    .select("id, title, kind, user_id, is_public, show_on_discover, is_featured, hidden_from_discover")
    .eq("id", id)
    .maybeSingle()
  if (data) return data as any
  // Before migration 120 the column isn't there: read without it.
  const { data: older } = await client
    .from("itineraries")
    .select("id, title, kind, user_id, is_public, show_on_discover, is_featured")
    .eq("id", id)
    .maybeSingle()
  return older ? ({ ...(older as any), hidden_from_discover: false } as any) : null
}

export function logAdminAction(entry: {
  actorId: string
  action: string
  targetType: "user" | "trip" | "settings"
  targetId: string
  targetLabel: string | null
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  details?: Record<string, unknown>
  ip?: string
}) {
  return writeAuditLog({
    actor_id: entry.actorId,
    action: entry.action,
    target_id: entry.targetId,
    ip_address: entry.ip,
    metadata: {
      target_type: entry.targetType,
      target_label: entry.targetLabel,
      ...(entry.before ? { before: entry.before } : {}),
      ...(entry.after ? { after: entry.after } : {}),
      ...(entry.details ?? {}),
    },
  })
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json()
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
