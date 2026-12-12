import { createClient } from "@/lib/supabase/client"
import { getGuestToken } from "@/lib/guest-identity"
import { toTripExtras, type ExtraSection, type TripExtras } from "@/lib/trip-extras"

/** Thrown text is for the console; the page shows its own words. */
function fail(error: { message?: string } | null): never {
  throw new Error(error?.message || "request failed")
}

export async function fetchTripExtras(tripId: string, signedIn: boolean): Promise<TripExtras | null> {
  const { data, error } = await createClient().rpc("trip_extras", {
    p_itinerary_id: tripId,
    p_guest_token: signedIn ? null : getGuestToken(),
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

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024

/** Uploads each picture, then records it against the trip. Returns how many were kept. */
export async function addPhotos(tripId: string, userId: string, files: File[]): Promise<number> {
  const supabase = createClient()
  let kept = 0
  for (const [i, file] of files.entries()) {
    if (!file.type.startsWith("image/") || file.size > PHOTO_MAX_BYTES) continue
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
    const path = `${tripId}/${userId}-${Date.now()}-${i}.${ext}`
    const { error: uploadError } = await supabase.storage
      .from("event-photos")
      .upload(path, file, { cacheControl: "3600", upsert: false })
    if (uploadError) fail(uploadError)
    const url = supabase.storage.from("event-photos").getPublicUrl(path).data.publicUrl
    const { error } = await supabase.rpc("trip_photo_add", {
      p_itinerary_id: tripId,
      p_storage_path: path,
      p_url: url,
      p_mime_type: file.type,
      p_file_size: file.size,
    })
    if (error) fail(error)
    kept += 1
  }
  return kept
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
