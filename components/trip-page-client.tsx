"use client"
import { shownName } from "@/lib/display-name"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/providers/auth-provider"
import { generalizeLocation } from "@/lib/location-utils"
import { addressMap, shownPlace, stopArea } from "@/lib/stop-address"
import { NO_NOTES, noteMap, shownNote, type TripNotes } from "@/lib/stop-notes"
import { getGuestToken } from "@/lib/guest-identity"
import { EventNotFound } from "@/components/event-not-found"
import { EventPrivate } from "@/components/event-private"
import { stolenFromHref } from "@/lib/trip-delete"
import { TripPageSkeleton, TripPageView, type TripCredit, type TripPageTrip } from "@/components/trip-page/trip-page-view"
import { useTripRsvp } from "@/components/trip-page/use-trip-rsvp"
import { settleMyAnswers } from "@/lib/my-answers"
import { answerFromParam, visitorKind } from "@/lib/trip-page"
import { currentSharePass, rememberSharePass } from "@/lib/share-pass"
import { toPlanAccess, type PlanAccess } from "@/lib/plan-access"
import { COHOST_PARAM, creditLine, creditMap, type StopCredits } from "@/lib/cohosts"
import { logGrowthEvent } from "@/lib/growth"
import { notePlanOpened } from "@/lib/sitting-plan"
import { censorText } from "@/lib/content-moderation"
import { isTripKind, tripDateLine } from "@/lib/trip-type"
import { sortStops, tripTimeZone } from "@/lib/stop-times"
import { buildTripDays } from "@/lib/trip-days"
import { loadTripRow, tripLoadMessage, TRIP_LOAD_FAILED_MESSAGE, TripLoadError, TripNotFoundError } from "@/lib/event-load"

// Function to check if a string is a valid UUID
const isValidUUID = (id: string) => {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  return uuidRegex.test(id)
}

// Helper to detect abort errors (including wrapped ones from Supabase / Next.js fetch)
const isAbortError = (err: any): boolean =>
  err?.name === "AbortError" ||
  err?.message?.includes("signal is aborted") ||
  err?.message?.includes("AbortError")

// Replace the getEventById function with this:
const getEventById = async (id: string) => {
  try {
    // Check if we have a valid ID
    if (!id) {
      throw new Error("No ID provided")
    }

    // For testing or demo purposes, return mock data for numeric IDs
    if (!isNaN(Number(id)) && !isValidUUID(id)) {
      return getMockEventData(id)
    }

    const supabase = createClient()

    // The trip with its owner and counts. No row (missing, or hidden from this
    // viewer by row-level security) throws TripNotFoundError.
    const itineraryData = await loadTripRow(supabase, id)

    // Fetch activities, packing items, expenses, and attendees in parallel for better performance
    const [
      { data: activitiesData, error: activitiesError },
      { data: packingData, error: packingError },
      { data: expensesData, error: expensesError },
      { data: attendeesData, error: attendeesError }
    ] = await Promise.all([
      supabase
        .from("activities")
        .select("*")
        .eq("itinerary_id", id)
        .order("start_time", { ascending: true }),
      supabase
        .from("packing_items")
        .select("*")
        .eq("itinerary_id", id),
      supabase
        .from("expenses")
        .select("*")
        .eq("itinerary_id", id),
      supabase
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
        .eq("itinerary_id", id)
    ])

    if (activitiesError) {
      console.error("Error fetching activities:", activitiesError)
    }

    if (packingError) {
      console.error("Error fetching packing items:", packingError)
    }

    if (expensesError) {
      console.error("Error fetching expenses:", expensesError)
    }

    if (attendeesError) {
      console.error("Error fetching attendees:", attendeesError)
    }

    // Determine if this is a trip or event based on date fields
    const isTrip = isTripKind(itineraryData.kind, itineraryData.start_date, itineraryData.end_date)

    const days = buildTripDays(activitiesData, isTrip, itineraryData.start_date, tripTimeZone(itineraryData))

    // Extract owner information
    const owner = Array.isArray(itineraryData.owner) ? itineraryData.owner[0] : itineraryData.owner

    // Extract metrics
    const metrics = Array.isArray(itineraryData.metrics) ? itineraryData.metrics[0] : itineraryData.metrics

    // Apply content censoring on public itineraries for display
    const censor = itineraryData.is_public
      ? (text: string | null) => (text ? censorText(text) : text)
      : (text: string | null) => text

    // Format the data to match the expected structure
    return {
      id: itineraryData.id,
      slug: itineraryData.slug ?? null,
      user_id: itineraryData.user_id,
      title: censor(itineraryData.title) || itineraryData.title,
      type: isTrip ? "Trip" : "Event",
      image: itineraryData.image_url || "/placeholder.svg?height=400&width=800",
      image_url: itineraryData.image_url,
      start_date: itineraryData.start_date,
      end_date: itineraryData.end_date,
      date: tripDateLine(itineraryData.start_date, itineraryData.end_date, itineraryData.date_tbd),
    date_tbd: itineraryData.date_tbd ?? false,
      location: itineraryData.location,
      is_public: itineraryData.is_public,
      invitations_enabled: itineraryData.invitations_enabled !== false,
      share_precise_location: itineraryData.share_precise_location ?? true,
      // Story 63: listed on discover, and whether the owner shows exact addresses to everyone.
      show_on_discover: itineraryData.show_on_discover === true,
      show_exact_addresses: itineraryData.show_exact_addresses === true,
      show_notes_public: itineraryData.show_notes_public === true,
      allow_link_steal: itineraryData.allow_link_steal !== false,
      ask_before_details: itineraryData.ask_before_details === true,
      packing_list_public: itineraryData.packing_list_public,
      expenses_public: itineraryData.expenses_public,
      theme: itineraryData.theme,
      font: itineraryData.font,
      cover_update_prompted: itineraryData.cover_update_prompted,
      host_name: shownName(owner),
      host_username: owner?.username ? `@${owner.username}` : null,
      host_avatar: owner?.avatar_url,
      host_profile_open: owner?.profile_open ?? true,
      organizer: {
        name: shownName(owner),
        username: owner?.username ? `@${owner.username}` : "@anonymous",
        avatar: owner?.avatar_url || "/placeholder.svg?height=40&width=40",
      },
      likes: 0, // Legacy field for compatibility
      like_count: metrics?.like_count || 0,
      comment_count: metrics?.comment_count || 0,
      save_count: metrics?.save_count || 0,
      view_count: metrics?.view_count || 0,
      description: censor(itineraryData.description),
      days: days,
      activities: sortStops(activitiesData || []), // Raw stops, in order
      // Format packing items
      packingList: packingData ? packingData.map((item: any) => ({
        id: item.id,
        name: item.name,
        category: item.category || "clothing",
        quantity: item.quantity || 1,
        packed: item.is_packed || false,
        url: item.url,
        tripId: id,
      })) : [],
      // Format expenses
      expenses: (() => {
        if (!expensesData || expensesData.length === 0) {
          return {
            categories: [],
            items: [],
            total: 0,
          }
        }

        const total = expensesData.reduce((sum: number, exp: any) => sum + Number(exp.amount), 0)
        const categoriesMap = new Map()

        expensesData.forEach((expense: any) => {
          const category = expense.category
          const amount = Number(expense.amount)
          if (categoriesMap.has(category)) {
            categoriesMap.set(category, categoriesMap.get(category) + amount)
          } else {
            categoriesMap.set(category, amount)
          }
        })

        return {
          categories: Array.from(categoriesMap.entries()).map(([name, amount]: [string, number]) => ({
            name,
            amount,
            percentage: total > 0 ? Math.round((amount / total) * 100) : 0
          })),
          items: expensesData.map((exp: any) => ({
            id: exp.id,
            category: exp.category,
            amount: Number(exp.amount),
            description: exp.description || "",
          })),
          total,
        }
      })(),
      // Format attendees/participants (confirmed attendees from itinerary_attendees)
      attendees: attendeesData ? attendeesData.map((attendee: any) => {
        const profile = Array.isArray(attendee.profiles) ? attendee.profiles[0] : attendee.profiles
        return {
          id: profile?.id || attendee.user_id,
          name: shownName(profile),
          avatar_url: profile?.avatar_url,
          role: attendee.role || 'member'
        }
      }) : [],
      people: [],
      discussion: [],
    }
  } catch (error) {
    console.error("Error in getEventById:", error)
    throw error
  }
}

// Fetch event data via the invite-view API route (bypasses RLS for invited users)
const getEventByInviteLink = async (id: string): Promise<any> => {
  const res = await fetch(`/api/itineraries/${id}/invite-view`)
  if (!res.ok) {
    if (res.status === 404) throw new TripNotFoundError()
    console.error("Error loading trip via invite link:", res.status)
    throw new TripLoadError()
  }

  const { itinerary: itineraryData, activities: activitiesData, packingItems: packingData, expenses: expensesData, attendees: attendeesData } = await res.json()

  // Reuse the same formatting logic as getEventById
  const isTrip = isTripKind(itineraryData.kind, itineraryData.start_date, itineraryData.end_date)

  const days = buildTripDays(activitiesData, isTrip, itineraryData.start_date, tripTimeZone(itineraryData))

  const owner = Array.isArray(itineraryData.owner) ? itineraryData.owner[0] : itineraryData.owner
  const metrics = Array.isArray(itineraryData.metrics) ? itineraryData.metrics[0] : itineraryData.metrics

  return {
    id: itineraryData.id,
    slug: itineraryData.slug ?? null,
    user_id: itineraryData.user_id,
    title: itineraryData.title,
    type: isTrip ? "Trip" : "Event",
    image: itineraryData.image_url || "/placeholder.svg?height=400&width=800",
    image_url: itineraryData.image_url,
    start_date: itineraryData.start_date,
    end_date: itineraryData.end_date,
    date: tripDateLine(itineraryData.start_date, itineraryData.end_date, itineraryData.date_tbd),
    date_tbd: itineraryData.date_tbd ?? false,
    location: itineraryData.location,
    is_public: itineraryData.is_public,
    invitations_enabled: itineraryData.invitations_enabled !== false,
    share_precise_location: itineraryData.share_precise_location ?? true,
    // Story 63: listed on discover, and whether the owner shows exact addresses to everyone.
    show_on_discover: itineraryData.show_on_discover === true,
    show_exact_addresses: itineraryData.show_exact_addresses === true,
    show_notes_public: itineraryData.show_notes_public === true,
    allow_link_steal: itineraryData.allow_link_steal !== false,
    ask_before_details: itineraryData.ask_before_details === true,
    packing_list_public: itineraryData.packing_list_public,
    expenses_public: itineraryData.expenses_public,
    theme: itineraryData.theme,
    font: itineraryData.font,
    cover_update_prompted: itineraryData.cover_update_prompted,
    host_name: shownName(owner),
    host_username: owner?.username ? `@${owner.username}` : null,
    host_avatar: owner?.avatar_url,
    host_profile_open: owner?.profile_open ?? true,
    organizer: {
      name: shownName(owner),
      username: owner?.username ? `@${owner.username}` : "@anonymous",
      avatar: owner?.avatar_url || "/placeholder.svg?height=40&width=40",
    },
    likes: 0,
    like_count: metrics?.like_count || 0,
    comment_count: metrics?.comment_count || 0,
    save_count: metrics?.save_count || 0,
    view_count: metrics?.view_count || 0,
    description: itineraryData.description,
    days: days,
    activities: sortStops(activitiesData || []),
    packingList: packingData ? packingData.map((item: any) => ({
      id: item.id, name: item.name, category: item.category || "clothing",
      quantity: item.quantity || 1, packed: item.is_packed || false, url: item.url, tripId: id,
    })) : [],
    expenses: (() => {
      if (!expensesData || expensesData.length === 0) {
        return { categories: [], items: [], total: 0 }
      }
      const total = expensesData.reduce((sum: number, exp: any) => sum + Number(exp.amount), 0)
      const categoriesMap = new Map()
      expensesData.forEach((expense: any) => {
        const category = expense.category
        const amount = Number(expense.amount)
        categoriesMap.set(category, (categoriesMap.get(category) || 0) + amount)
      })
      return {
        categories: Array.from(categoriesMap.entries()).map(([name, amount]: [string, number]) => ({
          name, amount, percentage: total > 0 ? Math.round((amount / total) * 100) : 0
        })),
        items: expensesData.map((exp: any) => ({
          id: exp.id, category: exp.category, amount: Number(exp.amount), description: exp.description || "",
        })),
        total,
      }
    })(),
    attendees: attendeesData ? attendeesData.map((attendee: any) => {
      const profile = Array.isArray(attendee.profiles) ? attendee.profiles[0] : attendee.profiles
      return {
        id: profile?.id || attendee.user_id,
        name: shownName(profile),
        avatar_url: profile?.avatar_url,
        role: attendee.role || 'member'
      }
    }) : [],
    people: [],
    discussion: [],
  }
}

// Mock data function for testing
const getMockEventData = (id: string) => {
  return {
    id: id,
    title: "Weekend in NYC",
    type: "Trip",
    image: "/placeholder.svg?height=400&width=800",
    date: "Mar 15-17, 2025",
    location: "New York, NY",
    organizer: {
      name: "Alex Rodriguez",
      username: "@alexr",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    likes: 24,
    description:
      "Exploring the best of New York City with friends! We'll visit museums, try local restaurants, and catch a Broadway show.",
    days: [
      {
        day: 1,
        date: "Mar 15, 2025",
        activities: [
          {
            id: "a1",
            title: "Brunch at Sarabeth's",
            time: "10:00 AM",
            location: "Central Park South",
            description: "Meet up for brunch to start our NYC adventure!",
            going: 4,
            maybe: 2,
            attendees: [
              { name: "Alex Rodriguez", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Taylor Moore", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Jordan Davis", avatar: "/placeholder.svg?height=24&width=24" },
            ],
          },
          {
            id: "a2",
            title: "Metropolitan Museum of Art",
            time: "1:00 PM",
            location: "5th Avenue",
            description: "Explore one of the world's greatest art museums.",
            going: 5,
            maybe: 1,
            attendees: [
              { name: "Alex Rodriguez", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Taylor Moore", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Jordan Davis", avatar: "/placeholder.svg?height=24&width=24" },
            ],
          },
        ],
      },
      {
        day: 2,
        date: "Mar 16, 2025",
        activities: [
          {
            id: "a4",
            title: "Walk the High Line",
            time: "9:00 AM",
            location: "Chelsea",
            description: "Scenic elevated park built on a historic freight rail line.",
            going: 3,
            maybe: 2,
            attendees: [
              { name: "Alex Rodriguez", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Taylor Moore", avatar: "/placeholder.svg?height=24&width=24" },
              { name: "Jordan Davis", avatar: "/placeholder.svg?height=24&width=24" },
            ],
          },
        ],
      },
    ],
    expenses: {
      categories: [
        { name: "Accommodation", amount: 1200, percentage: 40 },
        { name: "Transportation", amount: 600, percentage: 20 },
        { name: "Food & Dining", amount: 900, percentage: 30 },
        { name: "Activities", amount: 300, percentage: 10 },
      ],
      items: [
        { name: "Hotel", paidBy: "Alex Rodriguez", amount: 1200, perPerson: 300 },
        { name: "Broadway Tickets", paidBy: "You", amount: 800, perPerson: 200 },
        { name: "Dinner at Carbone", paidBy: "Taylor Moore", amount: 450, perPerson: 112.5 },
      ],
      total: 2450,
    },
    packingList: [
      { id: "p1", name: "T-shirts (5)", category: "Clothing", packed: true },
      { id: "p2", name: "Jeans (2)", category: "Clothing", packed: true },
      { id: "p3", name: "Jacket", category: "Clothing", packed: false },
    ],
    people: [
      {
        name: "Alex Rodriguez",
        email: "alex@example.com",
        avatar: "/placeholder.svg?height=40&width=40",
        status: "Admin",
      },
      {
        name: "Taylor Moore",
        email: "taylor@example.com",
        avatar: "/placeholder.svg?height=40&width=40",
        status: "Admin",
      },
    ],
    discussion: [
      {
        id: "d1",
        user: { name: "Alex Rodriguez", avatar: "/placeholder.svg?height=32&width=32" },
        message: "Hey everyone! I'm so excited for our NYC trip! Does anyone have preferences for the Broadway show?",
        timestamp: "10:25 AM",
      },
    ],
  }
}

interface EventData {
  id: string
  slug?: string | null
  title: string
  description: string | null
  start_date: string | null
  end_date: string | null
  destination: string | null
  user_id: string
  is_public: boolean
  /** False when the owner turned answers off. */
  invitations_enabled?: boolean
  packing_list_public?: boolean
  expenses_public?: boolean
  theme?: string
  font?: string
  cover_update_prompted?: boolean
  [key: string]: unknown
}

/** How long a plan page has to be in the background before it is read again. */
const REFRESH_AFTER_MS = 15_000

/**
 * The trip page itself. Rendered at /p/[slug] (the address people share) and,
 * for a trip the visitor cannot be redirected for, at /event/[id].
 */
/**
 * `initial` is the trip as the server read it for a logged-out visitor. It is
 * what the first HTML shows (and what stays on screen while the sign-in check
 * and the visitor's own read run), so a public page is never a loading shell.
 */
export function TripPageClient({
  id,
  initial = null,
  shareToken = null,
}: {
  id: string
  initial?: TripPageTrip | null
  /** The share link's code, when the plan was opened by its share link (story 89). */
  shareToken?: string | null
}) {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()
  const [event, setEvent] = useState<EventData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [isPrivate, setIsPrivate] = useState(false)
  const [isInvitee, setIsInvitee] = useState(false)
  const [isCohost, setIsCohost] = useState(false)
  const [credit, setCredit] = useState<TripCredit | null>(null)
  const [arrival, setArrival] = useState<{
    /** Story 91: the share link's code this device holds for the plan, if any. */
    pass: string | null
    shared: boolean
    hasInviteParam: boolean
    answer: ReturnType<typeof answerFromParam>
  } | null>(null)

  // How they got here, and any answer carried in the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    // Opening the share link keeps its code on this device, so coming back by
    // the readable address, or after signing in, still counts as invited.
    rememberSharePass(id, shareToken)
    const pass = currentSharePass(id, shareToken)
    setArrival({
      pass,
      shared: !!pass,
      hasInviteParam: params.has("invite") || params.has("rsvp"),
      answer: answerFromParam(params.get("rsvp")),
    })
  }, [id, shareToken])

  // "your friends see the changes as soon as you save" (story 89): the page
  // is never cached, so opening the link shows the plan as last saved, and a
  // friend who comes back to a page left open gets it read again, quietly.
  const [refresh, setRefresh] = useState(0)
  // Made a co-host by email (story 118), or answered here as a guest before
  // signing in (story 120). Taken up here, then the plan is read again (a
  // private one opens for them now). "are you in?" waits until this is done.
  const [claims, setClaims] = useState(0)
  const [settledFor, setSettledFor] = useState<string | null>(null)
  const settled = !user || settledFor === user.id
  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    settleMyAnswers(user.id).then((n) => {
      if (cancelled) return
      if (n > 0) setClaims((c) => c + 1)
      setSettledFor(user.id)
    })
    return () => {
      cancelled = true
    }
  }, [user?.id])
  useEffect(() => {
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > REFRESH_AFTER_MS) setRefresh((n) => n + 1)
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    // A read again after coming back: the plan stays on screen meanwhile, and
    // a failed read keeps what is shown.
    const quiet = refresh > 0

    const fetchEvent = async () => {
      const urlParams = new URLSearchParams(window.location.search)
      const isInviteLink = urlParams.has("invite") || urlParams.has("rsvp") || (!user && urlParams.has(COHOST_PARAM))

      // A plan that is not public can only be opened by its people. Someone
      // holding an invite link signs in first, then comes straight back.
      const signInToSeeIt = () => {
        if (quiet) return
        const returnPath = `${window.location.pathname}?${urlParams.toString()}`
        router.replace(`/auth?redirectTo=${encodeURIComponent(returnPath)}`)
      }

      try {
        if (!quiet) {
          setLoading(true)
          setError(null)
          setNotFound(false)
          setIsPrivate(false)
        }

        let eventData: any

        try {
          // Try the normal Supabase query first (subject to RLS)
          eventData = await getEventById(id as string)
        } catch (directErr: any) {
          if (cancelled) return

          // If the direct query failed and user has an invite link, try the
          // invite-view API route which bypasses RLS on the server side.
          if (user && isInviteLink) {
            eventData = await getEventByInviteLink(id as string)
          } else if (!user && isInviteLink && directErr instanceof TripNotFoundError) {
            signInToSeeIt()
            return
          } else {
            throw directErr
          }
        }

        // If the effect was cleaned up while we were fetching, bail out
        if (cancelled) return

        // Check if we have the necessary data to determine privacy
        // For mock data, assume it's public
        const isMockData = !isNaN(Number(id)) && !isValidUUID(id as string)

        // Co-hosts (admins) can view a private itinerary just like the owner.
        const cohost =
          !!user &&
          Array.isArray(eventData.attendees) &&
          eventData.attendees.some(
            (a: any) => a.id === user.id && (a.role === "admin" || a.role === "owner"),
          )
        const isOwner = !!user && user.id === eventData.user_id

        // Someone already on the list is asked "are you in?" however they got here.
        let invitee =
          !!user && Array.isArray(eventData.attendees) && eventData.attendees.some((a: any) => a.id === user.id)
        let invitationReadFailed = false
        if (user && !isOwner && !isMockData && !invitee) {
          const supabase = createClient()
          const { data: invitation, error: invError } = await supabase
            .from("itinerary_invitations")
            .select("id")
            .eq("itinerary_id", id as string)
            .eq("invitee_id", user.id)
            .limit(1)
            .maybeSingle()
          if (cancelled) return
          invitee = !!invitation
          invitationReadFailed = !!invError
        }

        if (!isMockData && eventData.is_public === false && !cohost && !isOwner) {
          if (!user) {
            if (isInviteLink) {
              signInToSeeIt()
              return
            }
            setIsPrivate(true)
            return
          }
          // An invite link grants access. So does an invitation; if that
          // could not be read (e.g. an RLS error), don't block access.
          if (!isInviteLink && !invitee && !invitationReadFailed) {
            setIsPrivate(true)
            return
          }
        }

        // Mask precise location for non-owners on public itineraries
        // (co-hosts are treated like the owner and see the precise location).
        if (!isOwner && !cohost && eventData.is_public && eventData.share_precise_location === false) {
          eventData.location = generalizeLocation(eventData.location || "")
          // Also mask activity locations
          if (eventData.activities) {
            eventData.activities = eventData.activities.map((activity: any) => ({
              ...activity,
              location: activity.location ? generalizeLocation(activity.location) : activity.location,
            }))
          }
          if (eventData.days) {
            eventData.days = eventData.days.map((day: any) => ({
              ...day,
              activities: day.activities?.map((activity: any) => ({
                ...activity,
                location: activity.location ? generalizeLocation(activity.location) : activity.location,
              })),
            }))
          }
        }

        if (!cancelled) {
          setIsInvitee(invitee)
          setIsCohost(cohost)
          setEvent(eventData)
        }
      } catch (err: any) {
        // Ignore AbortError — this happens when the effect is cleaned up
        // while a fetch is still in-flight (e.g. navigation, re-render).
        // Check both err.name and err.message because Supabase / Next.js
        // fetch wrappers may re-throw with a generic Error name.
        if (isAbortError(err) || cancelled || quiet) return

        console.error("Error fetching event:", err)
        if (err instanceof TripNotFoundError) {
          setNotFound(true)
        } else {
          setError(tripLoadMessage(err))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    if (id) {
      fetchEvent()
    }

    return () => {
      cancelled = true
    }
    // The person, not the session object: a token refresh is not a new visit.
  }, [id, user?.id, authLoading, router, refresh, claims]) // eslint-disable-line react-hooks/exhaustive-deps

  // Track view when event loads successfully
  useEffect(() => {
    if (!event || !id) return
    const controller = new AbortController()
    // Use the view API route which handles incrementing and interaction tracking
    fetch(`/api/itineraries/${id}/view`, { method: "POST", signal: controller.signal }).catch(() => {})
    return () => controller.abort()
  }, [event?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Count a logged-out open, marked with whether it came by the plan's own
  // share link (story 89), or an invite link. The admin numbers
  // count only those as "shared links opened" (story 80).
  useEffect(() => {
    if (!event || authLoading || user || !arrival) return
    logGrowthEvent("link_opened_logged_out", event.id, { viaShareLink: arrival.shared || arrival.hasInviteParam })
  }, [event?.id, authLoading, user, !!arrival]) // eslint-disable-line react-hooks/exhaustive-deps

  // "stolen from [author]" when this is a copy.
  useEffect(() => {
    if (!event || !isValidUUID(event.id)) return
    let cancelled = false
    createClient()
      .rpc("itinerary_stolen_from", { p_itinerary_id: event.id })
      .then(({ data }) => {
        const row = Array.isArray(data) ? data[0] : data
        // The original may be gone; the credit then points at its author.
        const href = row ? stolenFromHref(row) : null
        if (cancelled || !href) return
        setCredit({ name: row.author_name || "the original", href })
      })
    return () => {
      cancelled = true
    }
  }, [event?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const ready = !!event && !loading && !authLoading && !!arrival
  const isOwner = !!user && !!event && user.id === event.user_id
  const answersOpen = event?.invitations_enabled !== false

  // Story 78: when an admin hid this plan from discover, its owner sees why.
  // Only the owner (and admins) can read the reason; anyone else gets nothing.
  const [hiddenReason, setHiddenReason] = useState<string | null>(null)
  useEffect(() => {
    if (!isOwner || !event?.id) return
    let cancelled = false
    createClient()
      .from("discover_hides")
      .select("reason")
      .eq("itinerary_id", event.id)
      .is("unhidden_at", null)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setHiddenReason((data as { reason?: string } | null)?.reason ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [isOwner, event?.id])

  // Story 117: a plan its owner has just looked at isn't sitting.
  useEffect(() => {
    if (isOwner && event?.id) notePlanOpened(event.id)
  }, [isOwner, event?.id])

  // Story 91: who this person is to the plan, as the database sees it. The
  // share link's code goes with every read; nothing else counts.
  const pass = arrival?.pass ?? null
  const [access, setAccess] = useState<PlanAccess | null>(null)

  const rsvp = useTripRsvp({
    tripId: id,
    signedIn: !!user,
    enabled: ready && settled && isValidUUID(id) && access !== null,
    // An answer in the address comes from an email invitation; it is taken
    // only from someone who may answer.
    initialAnswer: answersOpen && arrival?.hasInviteParam && access?.can_answer ? (arrival.answer ?? null) : null,
    shareToken: pass,
  })

  // Story 63: exact stop addresses, for the people allowed them. The database
  // decides who (trip_stop_addresses); asked again when this viewer's answer changes.
  const myAnswer = rsvp.rows?.find((r) => r.is_you)?.response ?? ""
  // Asked again when this viewer's answer changes (it may put them on the plan).
  useEffect(() => {
    if (!event?.id || !isValidUUID(event.id) || authLoading || !arrival || !settled) return
    let cancelled = false
    createClient()
      .rpc("plan_access", { p_itinerary_id: event.id, p_guest_token: user ? null : getGuestToken(), p_share_token: pass })
      .then(({ data }) => {
        if (!cancelled) setAccess(toPlanAccess(data))
      })
    return () => {
      cancelled = true
    }
  }, [event?.id, user?.id, authLoading, settled, pass, myAnswer, refresh, claims]) // eslint-disable-line react-hooks/exhaustive-deps
  const [addresses, setAddresses] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!event?.id || !isValidUUID(event.id) || authLoading || !arrival) return
    let cancelled = false
    createClient()
      .rpc("trip_stop_addresses", { p_itinerary_id: event.id, p_guest_token: user ? null : getGuestToken(), p_share_token: pass })
      .then(({ data }) => {
        if (!cancelled) setAddresses(addressMap(data))
      })
    return () => {
      cancelled = true
    }
  }, [event?.id, user?.id, authLoading, myAnswer, pass]) // eslint-disable-line react-hooks/exhaustive-deps

  // Story 90: notes follow the same rule (trip_notes), asked again when this viewer's answer changes.
  const [notes, setNotes] = useState<TripNotes>(NO_NOTES)
  useEffect(() => {
    if (!event?.id || !isValidUUID(event.id) || authLoading || !arrival) return
    let cancelled = false
    createClient()
      .rpc("trip_notes", { p_itinerary_id: event.id, p_guest_token: user ? null : getGuestToken(), p_share_token: pass })
      .then(({ data }) => {
        if (!cancelled) setNotes(noteMap(data))
      })
    return () => {
      cancelled = true
    }
  }, [event?.id, user?.id, authLoading, myAnswer, pass]) // eslint-disable-line react-hooks/exhaustive-deps

  // Story 118: who added a stop. Asked only for someone on the plan; the database decides what they see.
  const seesNames = access?.on_plan === true
  const [credits, setCredits] = useState<StopCredits>({})
  useEffect(() => {
    if (!event?.id || !isValidUUID(event.id) || !seesNames) {
      setCredits({})
      return
    }
    let cancelled = false
    createClient()
      .rpc("plan_stop_credits", { p_itinerary_id: event.id, p_guest_token: user ? null : getGuestToken(), p_share_token: pass })
      .then(({ data }) => {
        if (!cancelled) setCredits(creditMap(data))
      })
    return () => {
      cancelled = true
    }
  }, [event?.id, user?.id, seesNames, myAnswer, pass, refresh, claims]) // eslint-disable-line react-hooks/exhaustive-deps

  const kind = visitorKind({
    isOwner,
    // Not before their answers are read: someone who has answered is never asked again, even for a moment.
    canAnswer: settled && access?.can_answer === true && rsvp.rows !== null,
    answersOpen,
  })
  // Story 91: on the plan (owner, share link, added by the owner) or not.
  const onPlan = isOwner || isCohost || access?.on_plan === true

  if (notFound) {
    return <EventNotFound />
  }

  if (isPrivate) {
    return <EventPrivate />
  }

  if (loading || authLoading || !arrival) {
    if (initial && !error) {
      return <TripPageView trip={initial} kind="visitor" isOwner={false} signedIn={false} userId={null} credit={credit} rsvp={rsvp} pending />
    }
    return <TripPageSkeleton />
  }

  if (error || !event) {
    return (
      <div className="brand-page flex min-h-screen items-center justify-center px-5 py-10 text-center lowercase">
        <div className="max-w-md">
          <h1 className="font-display text-2xl font-bold">that didn’t load</h1>
          <p role="alert" className="mt-2 normal-case text-brand-muted">
            {error || TRIP_LOAD_FAILED_MESSAGE}
          </p>
        </div>
      </div>
    )
  }

  // Story 91: hidden from anyone not on the plan (listed on discover or not),
  // unless the owner shows them to everyone.
  const listedHidden = !onPlan && event.show_exact_addresses !== true
  const notesHidden = !onPlan && event.show_notes_public !== true
  const trip: TripPageTrip = {
    id: event.id,
    slug: event.slug ?? null,
    title: event.title,
    isTrip: event.type === "Trip",
    location: listedHidden ? stopArea(event.location as string | null) : ((event.location as string | null) ?? null),
    start_date: event.start_date,
    end_date: event.end_date,
    date_tbd: (event.date_tbd as boolean | undefined) ?? false,
    user_id: event.user_id ?? null,
    host_name: (event.host_name as string | undefined) ?? null,
    host_avatar: (event.host_avatar as string | undefined) ?? null,
    host_profile_open: (event.host_profile_open as boolean | undefined) ?? true,
    answers_open: answersOpen,
    hidden_reason: isOwner ? hiddenReason : null,
    days: ((event.days as TripPageTrip["days"] | undefined) ?? []).map((day) => ({
      ...day,
      // People outside the plan see the area only.
      activities: day.activities.map((stop) => ({
        ...stop,
        location: shownPlace(stop.location, stop.id ? addresses[stop.id] : null, { listed: listedHidden }),
        // Story 90/91: for people outside the plan, a note only when trip_notes() gave it.
        description: shownNote(stop.description, stop.id ? notes.stops[stop.id] : null, { listed: notesHidden }),
        credit: onPlan && stop.id ? creditLine(credits[stop.id]) : null,
      })),
    })),
    listed: event.show_on_discover === true,
    show_exact_addresses: event.show_exact_addresses === true,
    show_notes_public: event.show_notes_public === true,
    allow_link_steal: (event.allow_link_steal as boolean | undefined) !== false,
    ask_before_details: (event.ask_before_details as boolean | undefined) === true,
    on_plan: onPlan,
    is_public: isOwner ? event.is_public : null,
    share_token: pass,
  }

  return <TripPageView trip={trip} kind={kind} isOwner={isOwner} signedIn={!!user} userId={user?.id ?? null} credit={credit} rsvp={rsvp} cohost={!isOwner && access?.cohost === true} />
}
