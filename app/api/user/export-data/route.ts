import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"

/**
 * API Endpoint: Export User Data
 *
 * Allows authenticated users to export all their data in JSON format
 * for GDPR compliance (Right to Data Portability)
 *
 * Queries tables directly instead of using an RPC function so that
 * the export works regardless of whether the latest migration has
 * been applied.
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient()

    // Check authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // First, fetch profile and itineraries to get itinerary IDs
    const [profileResult, itinerariesResult] = await Promise.all([
      supabase.from("my_profile").select("*").eq("id", user.id).single(),
      supabase.from("itineraries").select("*").eq("user_id", user.id),
    ])

    const itineraryIds = (itinerariesResult.data ?? []).map((i) => i.id)

    // Then fetch everything else in parallel (sub-tables need itinerary IDs)
    const [
      activitiesResult,
      packingItemsResult,
      expensesResult,
      commentsResult,
      savedResult,
      notificationsResult,
      behaviorResult,
    ] = await Promise.all([
      itineraryIds.length > 0
        ? supabase.from("activities").select("*").in("itinerary_id", itineraryIds)
        : Promise.resolve({ data: [], error: null }),
      itineraryIds.length > 0
        ? supabase.from("packing_items").select("*").in("itinerary_id", itineraryIds)
        : Promise.resolve({ data: [], error: null }),
      itineraryIds.length > 0
        ? supabase.from("expenses").select("*").in("itinerary_id", itineraryIds)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("comments").select("*").eq("user_id", user.id),
      supabase.from("saved_itineraries").select("*").eq("user_id", user.id),
      supabase.from("notifications").select("*").eq("user_id", user.id),
      supabase.from("user_behavior").select("*").eq("user_id", user.id).single(),
    ])

    // Story 63: each stop's exact address, kept apart from the area on the stop.
    const addressesResult =
      itineraryIds.length > 0
        ? await supabase.from("stop_addresses").select("activity_id, address").in("itinerary_id", itineraryIds)
        : { data: [] }
    // Story 90: each stop's note and each plan's own note, kept apart the same way.
    const [stopNotesResult, planNotesResult] =
      itineraryIds.length > 0
        ? await Promise.all([
            supabase.from("stop_notes").select("activity_id, note").in("itinerary_id", itineraryIds),
            supabase.from("plan_notes").select("itinerary_id, note").in("itinerary_id", itineraryIds),
          ])
        : [{ data: [] }, { data: [] }]
    const stopNotes = new Map(((stopNotesResult as { data: { activity_id: string; note: string }[] | null }).data ?? []).map((r) => [r.activity_id, r.note]))
    const planNotes = new Map(((planNotesResult as { data: { itinerary_id: string; note: string }[] | null }).data ?? []).map((r) => [r.itinerary_id, r.note]))
    const exact = new Map(((addressesResult as { data: { activity_id: string; address: string }[] | null }).data ?? []).map((r) => [r.activity_id, r.address]))

    // Nest activities, packing items, and expenses under their itineraries
    const itineraries = (itinerariesResult.data ?? []).map((itinerary) => ({
      ...itinerary,
      ...(planNotes.has(itinerary.id) ? { description: planNotes.get(itinerary.id) } : {}),
      activities: (activitiesResult.data ?? [])
        .filter((a) => a.itinerary_id === itinerary.id)
        .map((a) => ({
          ...a,
          ...(exact.has(a.id) ? { address: exact.get(a.id) } : {}),
          ...(stopNotes.has(a.id) ? { description: stopNotes.get(a.id) } : {}),
        })),
      packing_items: (packingItemsResult.data ?? []).filter((p) => p.itinerary_id === itinerary.id),
      expenses: (expensesResult.data ?? []).filter((e) => e.itinerary_id === itinerary.id),
    }))

    const exportData = {
      export_date: new Date().toISOString(),
      user_id: user.id,
      profile: profileResult.data ?? null,
      itineraries,
      comments: commentsResult.data ?? [],
      saved_itineraries: savedResult.data ?? [],
      notifications: notificationsResult.data ?? [],
      behavior: behaviorResult.data ?? null,
    }

    // Format the filename with current date
    const timestamp = new Date().toISOString().split("T")[0] // YYYY-MM-DD
    const filename = `tinerary-data-export-${timestamp}.json`

    // Return the data as a downloadable JSON file
    return new NextResponse(JSON.stringify(exportData, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    })
  } catch (error: any) {
    console.error("Error in export-data endpoint:", error)
    return NextResponse.json({ error: "Internal server error", details: error.message }, { status: 500 })
  }
}
