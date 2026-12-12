import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/server"
import { NO_NOTES, noteMap, shownNote, type TripNotes } from "@/lib/stop-notes"

// GET - Fetch itinerary data for invite link access
// Uses service role to bypass RLS for private itineraries,
// but only if the authenticated user has a valid invitation or the link contains invite params.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: itineraryId } = await params

    // Require authentication
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    // Use service role client to bypass RLS and read the itinerary
    const adminClient = createServiceRoleClient()

    // Fetch the itinerary
    const { data: itineraryData, error: itineraryError } = await adminClient
      .from("itineraries")
      .select(`
        *,
        owner:profiles!itineraries_user_id_fkey(
          id,
          name,
          username,
          avatar_url
        ),
        metrics:itinerary_metrics(
          like_count,
          comment_count,
          save_count,
          view_count
        )
      `)
      .eq("id", itineraryId)
      .single()

    if (itineraryError || !itineraryData) {
      return NextResponse.json({ error: "Trip not found" }, { status: 404 })
    }

    // Story 91: whether this person is on the plan is the database's call
    // (plan_access): the owner, a co-host, or someone the owner added or who
    // answered with the share link. A plan that is not public opens only for
    // them. Nothing here adds anyone to a plan.
    const isOwner = user.id === itineraryData.user_id
    const isPublic = itineraryData.is_public === true
    const { data: access } = await supabase.rpc("plan_access", { p_itinerary_id: itineraryId })
    const { data: onTrip } = await supabase.rpc("is_on_trip", { p_itinerary_id: itineraryId })
    const onThePlan = isOwner || (access as { on_plan?: boolean } | null)?.on_plan === true

    if (!isOwner && !isPublic && !onThePlan && onTrip !== true) {
      return NextResponse.json({ error: "Trip not found" }, { status: 404 })
    }

    // Fetch related data in parallel
    const [
      { data: activitiesData },
      { data: packingData },
      { data: expensesData },
      { data: attendeesData }
    ] = await Promise.all([
      adminClient
        .from("activities")
        .select("*")
        .eq("itinerary_id", itineraryId)
        .order("start_time", { ascending: true }),
      adminClient
        .from("packing_items")
        .select("*")
        .eq("itinerary_id", itineraryId),
      adminClient
        .from("expenses")
        .select("*")
        .eq("itinerary_id", itineraryId),
      adminClient
        .from("itinerary_attendees")
        .select(`
          user_id,
          role,
          profiles:user_id (
            id,
            name,
            username,
            avatar_url
          )
        `)
        .eq("itinerary_id", itineraryId)
    ])

    // Story 90: notes (a stop's and the plan's own) follow the address rule.
    // People on the plan get them all; anyone else gets what trip_notes()
    // hands their own session.
    let notes: TripNotes = NO_NOTES
    if (onThePlan) {
      const [{ data: stopNotes }, { data: planNote }] = await Promise.all([
        adminClient.from("stop_notes").select("activity_id, note").eq("itinerary_id", itineraryId),
        adminClient.from("plan_notes").select("note").eq("itinerary_id", itineraryId).maybeSingle(),
      ])
      notes = noteMap([...(stopNotes || []), ...(planNote ? [{ activity_id: null, note: planNote.note }] : [])])
    } else {
      const { data: given } = await supabase.rpc("trip_notes", { p_itinerary_id: itineraryId, p_guest_token: null })
      notes = noteMap(given)
    }
    const listed = !onThePlan

    return NextResponse.json({
      itinerary: { ...itineraryData, description: shownNote(itineraryData.description, notes.plan, { listed }) },
      activities: (activitiesData || []).map((a: any) => ({
        ...a,
        description: shownNote(a.description, notes.stops[a.id], { listed }),
      })),
      packingItems: onThePlan ? packingData || [] : [],
      expenses: onThePlan ? expensesData || [] : [],
      attendees: onThePlan ? attendeesData || [] : [],
    })
  } catch (error: any) {
    console.error("Error in invite-view:", error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
