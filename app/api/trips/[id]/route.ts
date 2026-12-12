import { NextRequest, NextResponse } from "next/server"
import { createClient, createServiceRoleClient } from "@/lib/supabase/server"
import { filesByBucket } from "@/lib/trip-delete"
import { COVER_BUCKET } from "@/lib/cover-media"
import { sendTripCancelledEmails } from "@/lib/server/trip-cancelled-emails"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * DELETE /api/trips/[id]: the owner deletes a trip or event for good.
 *
 * delete_trip() runs as the signed-in person and does everything in the
 * database in one transaction: it refuses anyone but the owner, writes the
 * cancellation alerts, and deletes the trip with all that hangs off it. It
 * returns the stored image files that belonged to the trip; those are removed
 * here, after the rows are gone. A file that will not delete is logged and
 * left: the trip is already gone and nothing points at the file any more.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "sign in first" }, { status: 401 })

  // A minute of slack for the gap between this server's clock and the database's.
  const since = new Date(Date.now() - 60_000).toISOString()
  const { data, error } = await supabase.rpc("delete_trip", { p_id: id })
  if (error) {
    const status = error.code === "42501" ? 403 : 500
    if (status === 500) console.error("delete_trip failed:", error)
    return NextResponse.json({ error: status === 403 ? "not yours" : "not deleted" }, { status })
  }
  if (!data?.deleted) return NextResponse.json({ error: "not found" }, { status: 404 })

  let filesLeft = 0
  const groups = filesByBucket(data.files)
  if (Object.keys(groups).length > 0) {
    try {
      const storage = createServiceRoleClient().storage
      for (const [bucket, paths] of Object.entries(groups)) {
        const { error: removeError } = await storage.from(bucket).remove(paths)
        if (removeError) {
          filesLeft += paths.length
          console.error(`delete trip ${id}: could not remove files from ${bucket}:`, removeError)
        }
      }
    } catch (e) {
      filesLeft = Object.values(groups).reduce((n, paths) => n + paths.length, 0)
      console.error(`delete trip ${id}: files not removed:`, e)
    }
  }

  // Story 66: the cover media files live in the trip's own folder. The rows
  // went with the trip; the folder is emptied here, including any upload the
  // owner started and never saved.
  try {
    const covers = createServiceRoleClient().storage.from(COVER_BUCKET)
    const { data: listed } = await covers.list(id, { limit: 100 })
    const paths = (listed ?? []).map((file: { name: string }) => `${id}/${file.name}`).filter((p: string) => !p.includes(".."))
    if (paths.length > 0) {
      const { error: removeError } = await covers.remove(paths)
      if (removeError) {
        filesLeft += paths.length
        console.error(`delete trip ${id}: could not remove cover media:`, removeError)
      }
    }
  } catch (e) {
    console.error(`delete trip ${id}: cover media not removed:`, e)
  }

  // Story 45: the people who got the in-app "cancelled" alert also get it by
  // email. Awaited, so the host doesn't stop the function mid-send.
  let emailed = 0
  if ((data.notified ?? 0) > 0) {
    try {
      const result = await sendTripCancelledEmails(createServiceRoleClient(), { ownerId: user.id, title: data.title, since })
      emailed = result.sent
    } catch (e) {
      console.error(`delete trip ${id}: cancelled emails not sent:`, e)
    }
  }

  return NextResponse.json({ deleted: true, notified: data.notified ?? 0, emailed, filesLeft })
}
