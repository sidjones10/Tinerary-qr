import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { typedMatches, userConfirmWord, userLabel } from "@/lib/admin-actions"
import { countUserData } from "@/lib/admin-action-counts"
import { loadUserTarget, logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"

/**
 * Reset an account (story 78): deletes what the person made and clears their
 * profile details, keeps their sign-in, name and username. Only goes ahead
 * when the request carries the person's username (or name) typed out.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const body = await readJson(request)

  if (id === auth.user.id) return NextResponse.json({ error: "you can't reset your own account here" }, { status: 400 })
  const target = await loadUserTarget(auth.adminClient, id)
  if (!target) return NextResponse.json({ error: "not found" }, { status: 404 })
  if (!typedMatches(body.confirm, userConfirmWord(target))) {
    return NextResponse.json({ error: `type ${userConfirmWord(target)} to confirm` }, { status: 400 })
  }

  const db = auth.adminClient
  const removed = await countUserData(db, id)
  const steps = [
    db.from("itineraries").delete().eq("user_id", id),
    db.from("saved_itineraries").delete().eq("user_id", id),
    db.from("comments").delete().eq("user_id", id),
    db.from("user_interactions").delete().eq("user_id", id),
  ]
  for (const step of steps) {
    const { error } = await step
    if (error) return NextResponse.json({ error: "the reset stopped part way: " + error.message }, { status: 500 })
  }
  const cleared = { bio: null, avatar_url: null, cover_url: null, location: null, website: null }
  const { error } = await db.from("profiles").update({ ...cleared, updated_at: new Date().toISOString() }).eq("id", id)
  if (error) return NextResponse.json({ error: "the reset stopped part way: " + error.message }, { status: 500 })

  await logAdminAction({
    actorId: auth.user.id,
    action: "user_reset",
    targetType: "user",
    targetId: id,
    targetLabel: userLabel(target),
    after: cleared,
    details: { removed: { plans: removed.plans, comments: removed.comments, saves: removed.saves, activity: removed.activity } },
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true, removed })
}
