import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import {
  ADMIN_ACTION_LABELS,
  CLIENT_REPORTED_ACTIONS,
  actionLabel,
  logAdminAction,
  type AdminAction,
  type AuditTargetType,
} from "@/lib/admin-audit"

/**
 * Story 79: the admin audit log.
 *
 * GET lists entries newest first, filtered by person (?actor=<id>) and
 * action (?action=<name>). It used to ask PostgREST to embed "admin:admin_id",
 * a column the table never had; that query errored, the error was dropped,
 * and the page said "no audit logs yet" over a table with entries in it.
 * People are now looked up in a second query, and a failed read is a 500.
 *
 * POST lets an admin page record something only the browser sees (signing in
 * to admin, opening a user). It is always recorded as the signed-in admin and
 * only for CLIENT_REPORTED_ACTIONS.
 *
 * There is deliberately no PUT, PATCH or DELETE: entries cannot be edited or
 * removed from the interface (and migration 117 makes the table refuse it).
 *
 * No email addresses are returned: people are shown by name and username.
 */

const PAGE_SIZE = 30

type Person = { id: string; name: string | null; username: string | null }

async function peopleById(adminClient: any, ids: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids.filter(Boolean))]
  const map = new Map<string, Person>()
  if (unique.length === 0) return map
  const { data } = await adminClient.from("profiles").select("id, name, username").in("id", unique)
  for (const p of (data as Person[] | null) ?? []) map.set(p.id, { id: p.id, name: p.name, username: p.username })
  return map
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { adminClient } = auth

  try {
    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get("page") || "1") || 1)
    const actor = searchParams.get("actor") || ""
    const action = searchParams.get("action") || ""
    const offset = (page - 1) * PAGE_SIZE

    let logsQuery = adminClient
      .from("admin_audit_logs")
      .select("id, actor_id, action, target_id, metadata, ip_address, created_at", { count: "exact" })
    if (actor) logsQuery = logsQuery.eq("actor_id", actor)
    if (action) logsQuery = logsQuery.eq("action", action)
    const logsResult = await logsQuery.order("created_at", { ascending: false }).range(offset, offset + PAGE_SIZE - 1)

    if (logsResult.error) {
      console.error("Admin audit log read failed:", logsResult.error.message)
      return NextResponse.json({ error: "the audit log could not be read" }, { status: 500 })
    }

    // Everyone who has an entry, for the person filter. The table is small and
    // append-only; 5000 rows of one uuid column is a cheap read.
    const [actorsResult, actionsResult, loginResult] = await Promise.all([
      adminClient.from("admin_audit_logs").select("actor_id").limit(5000),
      adminClient.from("admin_audit_logs").select("action").limit(5000),
      adminClient
        .from("login_events")
        .select("id, user_id, ip_address, user_agent, created_at, revoked")
        .order("created_at", { ascending: false })
        .limit(20),
    ])

    const logs = (logsResult.data as any[]) ?? []
    const loginEvents = (loginResult.data as any[]) ?? []
    const actorIds = ((actorsResult.data as any[]) ?? []).map((r) => r.actor_id)
    const people = await peopleById(adminClient, [
      ...actorIds,
      ...logs.map((l) => l.actor_id),
      ...loginEvents.map((e) => e.user_id),
    ])

    const seenActions = new Set<string>(((actionsResult.data as any[]) ?? []).map((r) => r.action))
    for (const a of Object.keys(ADMIN_ACTION_LABELS)) seenActions.add(a)

    const total = logsResult.count ?? logs.length
    return NextResponse.json({
      logs: logs.map((l) => ({
        ...l,
        label: actionLabel(l.action),
        actor: people.get(l.actor_id) ?? { id: l.actor_id, name: null, username: null },
      })),
      loginEvents: loginEvents.map((e) => ({ ...e, person: people.get(e.user_id) ?? null })),
      people: [...new Set(actorIds)]
        .map((id) => people.get(id) ?? { id, name: null, username: null })
        .sort((a, b) => (a.name ?? a.username ?? "").localeCompare(b.name ?? b.username ?? "")),
      actions: [...seenActions].sort().map((a) => ({ action: a, label: actionLabel(a) })),
      total,
      page,
      totalPages: Math.ceil(total / PAGE_SIZE),
    })
  } catch (error) {
    console.error("Admin audit log error:", error)
    return NextResponse.json({ error: "the audit log could not be read" }, { status: 500 })
  }
}

const TARGET_TYPES: readonly AuditTargetType[] = ["user", "trip", "settings", "email", "email_log"]

export async function POST(request: NextRequest) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 })
  }

  const action = body?.action as AdminAction
  if (!CLIENT_REPORTED_ACTIONS.includes(action)) {
    return NextResponse.json({ error: "this action can't be reported from a page" }, { status: 400 })
  }

  const t = body?.target
  const target =
    t && TARGET_TYPES.includes(t.type)
      ? {
          type: t.type as AuditTargetType,
          id: typeof t.id === "string" ? t.id.slice(0, 200) : null,
          label: typeof t.label === "string" ? t.label.slice(0, 200) : null,
        }
      : undefined

  const details: Record<string, unknown> = {}
  if (body?.details && typeof body.details === "object") {
    // Small, flat details only (e.g. what a reset removed).
    for (const [k, v] of Object.entries(body.details).slice(0, 20)) {
      if (["string", "number", "boolean"].includes(typeof v)) details[k] = typeof v === "string" ? v.slice(0, 500) : v
    }
  }

  const ok = await logAdminAction({ actorId: auth.user.id, action, target, details, request })
  if (!ok) return NextResponse.json({ error: "the audit log could not be written" }, { status: 500 })
  return NextResponse.json({ ok: true })
}
