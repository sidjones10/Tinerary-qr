import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"
import { sharePass } from "@/lib/share-pass"
import type { PreparedPhoto } from "@/lib/photo-upload"
import { toTripExtras, type ExtraSection, type TripExtras } from "@/lib/trip-extras"

/** Thrown text is for the console; the page shows its own words. */
function fail(error: { message?: string } | null): never {
  throw new Error(error?.message || "request failed")
}

export async function fetchTripExtras(tripId: string, signedIn: boolean): Promise<TripExtras | null> {
  const { data, error } = await createClient().rpc("trip_extras", {
    p_itinerary_id: tripId,
    p_guest_token: signedIn ? null : getGuestToken(),
    // Story 91: the share link this device opened the plan with, if any.
    p_share_token: sharePass(tripId),
  })
  if (error) fail(error)
  return toTripExtras(data)
}

export async function switchSection(tripId: string, section: ExtraSection, on: boolean): Promise<void> {
  const { error } = await createClient().rpc("trip_extras_switch", {
    p_itinerary_id: tripId,
    p_section: section,
    p_on: on,
  })
  if (error) fail(error)
}

/** Story 62: on a public trip, the owner lets visitors see the group's photos (or stops). */
export async function setPhotosPublic(tripId: string, on: boolean): Promise<void> {
  const { error } = await createClient().rpc("trip_extras_switch", { p_itinerary_id: tripId, p_section: "photos_public", p_on: on })
  if (error) throw error
}

export async function addPackingItem(tripId: string, name: string): Promise<void> {
  const { error } = await createClient().rpc("trip_packing_add", { p_itinerary_id: tripId, p_name: name })
  if (error) fail(error)
}

export async function tickPackingItem(itemId: string, on: boolean): Promise<void> {
  const { error } = await createClient().rpc("trip_packing_tick", { p_item_id: itemId, p_on: on })
  if (error) fail(error)
}

export async function addComment(tripId: string, text: string): Promise<void> {
  const { error } = await createClient().rpc("trip_comment_add", { p_itinerary_id: tripId, p_text: text })
  if (error) fail(error)
}

/** Changes the words of a comment. Only whoever wrote it. */
export async function editComment(commentId: string, text: string): Promise<void> {
  const { error } = await createClient().rpc("trip_comment_edit", { p_id: commentId, p_text: text })
  if (error) fail(error)
}

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024

export interface NewPhoto {
  photo: PreparedPhoto
  caption: string
  /** The trip day to file it under, or null for no day. */
  day: number | null
}

/** Uploads each picture (already made smaller), then records it with its caption and day. */
export async function addPhotos(tripId: string, userId: string, photos: NewPhoto[]): Promise<number> {
  const supabase = createClient()
  let kept = 0
  for (const [i, { photo, caption, day }] of photos.entries()) {
    const path = `${tripId}/${userId}-${Date.now()}-${i}.${photo.ext}`
    const { error: uploadError } = await supabase.storage
      .from("event-photos")
      .upload(path, photo.blob, { cacheControl: "3600", upsert: false, contentType: photo.type })
    if (uploadError) fail(uploadError)
    const url = supabase.storage.from("event-photos").getPublicUrl(path).data.publicUrl
    const { error } = await supabase.rpc("trip_photo_add", {
      p_itinerary_id: tripId,
      p_storage_path: path,
      p_url: url,
      p_mime_type: photo.type,
      p_file_size: photo.blob.size,
      p_caption: caption.trim() || null,
      p_day: day,
      p_width: photo.width,
      p_height: photo.height,
      p_taken_at: photo.takenAt,
    })
    if (error) fail(error)
    kept += 1
  }
  return kept
}

/** Changes a photo's caption and day. Whoever added it, or the owner. */
export async function editPhoto(photoId: string, caption: string, day: number | null): Promise<void> {
  const { error } = await createClient().rpc("trip_photo_edit", {
    p_photo_id: photoId,
    p_caption: caption.trim() || null,
    p_day: day,
  })
  if (error) fail(error)
}

export interface ExpenseInput {
  id: string | null
  title: string
  amount: number
  date: string
  category: string
  paidBy: string
  splits: { user_id: string; amount: number }[]
}

export async function saveExpense(tripId: string, input: ExpenseInput): Promise<void> {
  const { error } = await createClient().rpc("trip_expense_save", {
    p_itinerary_id: tripId,
    p_expense_id: input.id,
    p_title: input.title,
    p_amount: input.amount,
    p_date: input.date,
    p_category: input.category,
    p_paid_by: input.paidBy,
    p_splits: input.splits,
  })
  if (error) fail(error)
}

export async function removeExpense(expenseId: string): Promise<void> {
  const { error } = await createClient().rpc("trip_expense_hide", { p_expense_id: expenseId })
  if (error) fail(error)
}

/** Records that two people settled up outside the app. No money moves. */
export async function markPaid(tripId: string, from: string, to: string, amount: number): Promise<void> {
  const { error } = await createClient().rpc("trip_expense_pay", {
    p_itinerary_id: tripId,
    p_from: from,
    p_to: to,
    p_amount: amount,
  })
  if (error) fail(error)
}

export async function undoPaid(paymentId: string): Promise<void> {
  const { error } = await createClient().rpc("trip_expense_unpay", { p_payment_id: paymentId })
  if (error) fail(error)
}

/** Hides one photo, packing item or comment. Nothing is deleted. */
export async function removeExtra(kind: "photo" | "packing" | "comment", id: string): Promise<void> {
  const { error } = await createClient().rpc("trip_extra_remove", { p_kind: kind, p_id: id })
  if (error) fail(error)
}
