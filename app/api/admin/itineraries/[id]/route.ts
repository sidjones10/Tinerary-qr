import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { tripConfirmWord, typedMatches } from "@/lib/admin-actions"
import { countTripData } from "@/lib/admin-action-counts"
import { loadTripTarget, logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"

/** What deleting this trip or event would remove (story 78). Reads only. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const trip = await loadTripTarget(auth.adminClient, id)
  if (!trip) return NextResponse.json({ error: "not found" }, { status: 404 })
  let reason: string | null = null
  if (trip.hidden_from_discover) {
    const { data } = await auth.adminClient
      .from("discover_hides")
      .select("reason")
      .eq("itinerary_id", id)
      .is("unhidden_at", null)
      .maybeSingle()
    reason = (data as { reason?: string } | null)?.reason ?? null
  }
  const counts = await countTripData(auth.adminClient, id)
  return NextResponse.json({ trip: { ...trip, hidden_reason: reason }, counts })
}

/**
 * Delete a trip or event for good (story 78). Only goes ahead when the
 * request carries the title typed out. Everything on it goes with it
 * (ON DELETE CASCADE, migration 104); stolen copies stay.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const body = await readJson(request)

  const trip = await loadTripTarget(auth.adminClient, id)
  if (!trip) return NextResponse.json({ error: "not found" }, { status: 404 })
  if (!typedMatches(body.confirm, tripConfirmWord(trip))) {
    return NextResponse.json({ error: `type ${tripConfirmWord(trip)} to confirm` }, { status: 400 })
  }

  const removed = await countTripData(auth.adminClient, id)
  const { error } = await auth.adminClient.from("itineraries").delete().eq("id", id)
  if (error) return NextResponse.json({ error: "couldn't delete it: " + error.message }, { status: 500 })

  await logAdminAction({
    actorId: auth.user.id,
    action: "trip_deleted",
    targetType: "trip",
    targetId: id,
    targetLabel: trip.title ?? null,
    before: { title: trip.title ?? null, owner_id: trip.user_id, is_public: trip.is_public ?? null },
    details: { removed, report_id: typeof body.reportId === "string" ? body.reportId : undefined },
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true, removed })
}
