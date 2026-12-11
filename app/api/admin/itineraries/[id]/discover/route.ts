import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { cleanReason } from "@/lib/admin-actions"
import { loadTripTarget, logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"

/**
 * Hide a trip or event from discover, or put it back (story 78).
 *
 * Hiding needs a reason, which the owner sees on their plan. It never
 * changes the owner's public/private setting and never deletes anything;
 * a featured plan stops being featured. Unhiding closes the hide and keeps
 * its row as history (discover_hides, migration 120).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const body = await readJson(request)
  if (typeof body.hidden !== "boolean") return NextResponse.json({ error: "say hidden: true or false" }, { status: 400 })
  const hide = body.hidden

  const db = auth.adminClient
  const trip = await loadTripTarget(db, id)
  if (!trip) return NextResponse.json({ error: "not found" }, { status: 404 })
  const now = new Date().toISOString()

  if (hide) {
    const reason = cleanReason(body.reason)
    if (!reason) return NextResponse.json({ error: "write a reason. the owner will see it." }, { status: 400 })
    if (trip.hidden_from_discover) return NextResponse.json({ error: "already hidden" }, { status: 409 })

    const { error: hideError } = await db
      .from("discover_hides")
      .insert({ itinerary_id: id, reason, hidden_by: auth.user.id, hidden_at: now })
    if (hideError) {
      return NextResponse.json({ error: "couldn't hide it. has migration 120 been applied?" }, { status: 500 })
    }
    const { error } = await db.from("itineraries").update({ hidden_from_discover: true, is_featured: false }).eq("id", id)
    if (error) {
      await db.from("discover_hides").delete().eq("itinerary_id", id).is("unhidden_at", null)
      return NextResponse.json({ error: "couldn't hide it: " + error.message }, { status: 500 })
    }

    await logAdminAction({
      actorId: auth.user.id,
      action: "trip_hidden_from_discover",
      targetType: "trip",
      targetId: id,
      targetLabel: trip.title ?? null,
      before: { hidden_from_discover: false, is_featured: (trip as any).is_featured ?? false },
      after: { hidden_from_discover: true, is_featured: false },
      details: { reason, report_id: typeof body.reportId === "string" ? body.reportId : undefined },
      ip: getClientIp(request),
    })
    return NextResponse.json({ success: true, hidden: true, reason })
  }

  if (!trip.hidden_from_discover) return NextResponse.json({ error: "not hidden" }, { status: 409 })
  const { error } = await db.from("itineraries").update({ hidden_from_discover: false }).eq("id", id)
  if (error) return NextResponse.json({ error: "couldn't unhide it: " + error.message }, { status: 500 })
  await db
    .from("discover_hides")
    .update({ unhidden_at: now, unhidden_by: auth.user.id })
    .eq("itinerary_id", id)
    .is("unhidden_at", null)

  await logAdminAction({
    actorId: auth.user.id,
    action: "trip_unhidden_from_discover",
    targetType: "trip",
    targetId: id,
    targetLabel: trip.title ?? null,
    before: { hidden_from_discover: true },
    after: { hidden_from_discover: false },
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true, hidden: false })
}
