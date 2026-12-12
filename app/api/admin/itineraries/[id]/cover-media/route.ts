import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { loadTripTarget, logAdminAction } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"
import { COVER_BUCKET } from "@/lib/cover-media"

/**
 * Story 66: a reported plan's cover media, for the admin who reviews it.
 *
 * GET lists every photo, including those under review (off discover while a
 * report is pending). Dismissing or resolving the report (PATCH
 * /api/admin/reports) puts them back on discover; DELETE here removes them
 * for good, files included, and writes the audit log. The plan itself is
 * untouched: hiding it is /api/admin/itineraries/[id]/discover.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const { data, error } = await auth.adminClient
    .from("itinerary_cover_media")
    .select("id, kind, url, position, under_review, created_at")
    .eq("itinerary_id", id)
    .order("position", { ascending: true })
  if (error) return NextResponse.json({ media: [] })
  return NextResponse.json({ media: data ?? [] })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const db = auth.adminClient
  const trip = await loadTripTarget(db, id)
  if (!trip) return NextResponse.json({ error: "not found" }, { status: 404 })

  const { data: rows, error } = await db.from("itinerary_cover_media").delete().eq("itinerary_id", id).select("storage_path")
  if (error) return NextResponse.json({ error: "couldn't remove them. has migration 125 been applied?" }, { status: 500 })
  const paths = (rows ?? []).map((r: { storage_path: string }) => r.storage_path).filter((p) => p && p.startsWith(`${id}/`))
  let filesLeft = 0
  if (paths.length > 0) {
    const { error: removeError } = await db.storage.from(COVER_BUCKET).remove(paths)
    if (removeError) filesLeft = paths.length
  }

  await logAdminAction({
    actorId: auth.user.id,
    action: "cover_media_removed",
    targetType: "trip",
    targetId: id,
    targetLabel: trip.title ?? null,
    before: { cover_media: paths.length },
    after: { cover_media: 0 },
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true, removed: paths.length, filesLeft })
}
