import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"

/**
 * Story 78: "view the site as another account type" changes only the admin's
 * own account (saved from the settings page). This records the switch in the
 * audit log, with before and after.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const body = await readJson(request)
  const pick = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})
  await logAdminAction({
    actorId: auth.user.id,
    action: "admin_view_as_changed",
    targetType: "settings",
    targetId: auth.user.id,
    targetLabel: "view the site as",
    before: pick(body.before),
    after: pick(body.after),
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true })
}
