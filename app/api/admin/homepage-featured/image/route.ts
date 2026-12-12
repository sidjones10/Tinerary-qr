import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { COVER_BUCKET } from "@/lib/cover-media"
import { CARD_WIDTHS, MAX_IMAGE_BYTES, cardImagePath } from "@/lib/homepage"

/**
 * Story 98: keep a homepage-sized copy of a featured plan's cover, made in the
 * admin's browser (480 and 960 wide, JPEG). Saved next to the plan's own cover
 * files, so deleting the plan removes it too. Refused over 300 KB.
 *
 * POST form: itinerary_id, width (480 or 960), file
 */
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response

  const form = await request.formData().catch(() => null)
  const id = String(form?.get("itinerary_id") ?? "")
  const width = Number(form?.get("width"))
  const file = form?.get("file")

  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "which plan?" }, { status: 400 })
  if (!(CARD_WIDTHS as readonly number[]).includes(width)) return NextResponse.json({ error: "width must be 480 or 960" }, { status: 400 })
  if (!(file instanceof Blob) || file.type !== "image/jpeg") return NextResponse.json({ error: "send a jpeg" }, { status: 400 })
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "that copy is over 300 KB" }, { status: 400 })

  const db = auth.adminClient
  const { data: plan } = await db.from("itineraries").select("id").eq("id", id).maybeSingle()
  if (!plan) return NextResponse.json({ error: "no such plan" }, { status: 404 })

  const path = cardImagePath(id, width)
  const { error } = await db.storage.from(COVER_BUCKET).upload(path, file, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" })
  if (error) return NextResponse.json({ error: "couldn't save the photo: " + error.message }, { status: 500 })

  // A new version gets a new address, so browsers don't keep showing an old copy.
  const url = `${db.storage.from(COVER_BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`
  return NextResponse.json({ url })
}
