import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { isAdminUser, userLabel } from "@/lib/admin-actions"
import { loadUserTarget, logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"

/**
 * Make someone an admin, or take it away (story 78). The page only offers
 * "make admin" to people who aren't admins and "remove admin" to people who
 * are; this checks the same thing so a stale page can't do the wrong one.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const body = await readJson(request)
  if (typeof body.admin !== "boolean") return NextResponse.json({ error: "say admin: true or false" }, { status: 400 })
  const makeAdmin = body.admin

  const target = await loadUserTarget(auth.adminClient, id)
  if (!target) return NextResponse.json({ error: "not found" }, { status: 404 })
  const wasAdmin = isAdminUser(target)

  if (makeAdmin && wasAdmin) return NextResponse.json({ error: "already an admin" }, { status: 409 })
  if (!makeAdmin && !wasAdmin) return NextResponse.json({ error: "not an admin" }, { status: 409 })
  if (!makeAdmin && id === auth.user.id) {
    return NextResponse.json({ error: "you can't remove your own admin. ask another admin." }, { status: 400 })
  }

  const after = { is_admin: makeAdmin, role: makeAdmin ? "admin" : "user" }
  const { error } = await auth.adminClient.from("profiles").update(after).eq("id", id)
  if (error) return NextResponse.json({ error: "couldn't save that" }, { status: 500 })

  await logAdminAction({
    actorId: auth.user.id,
    action: makeAdmin ? "admin_granted" : "admin_removed",
    targetType: "user",
    targetId: id,
    targetLabel: userLabel(target),
    before: { is_admin: target.is_admin ?? false, role: target.role ?? null },
    after,
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true, ...after })
}
