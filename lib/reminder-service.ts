import { createServiceRoleClient } from "@/lib/supabase/server"
import { addressMap } from "@/lib/stop-address"
import { noteMap } from "@/lib/stop-notes"
import { createNotification, NotificationType, getUserNotificationPreferences } from "@/lib/notification-service"
import { APP_URL, sendCountdownReminderEmail } from "@/lib/email-notifications"
import { sendPushNotification } from "@/lib/push-notifications"

// Re-export pure utilities so existing server-side imports still work
export {
  REMINDER_INTERVALS,
  REMINDER_LABELS,
  getReminderTypeForTime,
  formatTimeRemaining,
  getUpcomingReminders,
  shouldPromptCoverUpdate,
} from "@/lib/reminder-utils"
export type { ReminderType } from "@/lib/reminder-utils"

import type { ReminderType } from "@/lib/reminder-utils"
import { REMINDER_LABELS, isCoverPromptDue, isUntimedActivity } from "@/lib/reminder-utils"
import { resolveTimeZone } from "@/lib/timezone"
import {
  STOP_PUSH_TYPE,
  calendarDateText,
  dayBeforeRecipients,
  isDayBeforeReminderDue,
  isStopPushDue,
  recipientTimeZone,
  stopPushRecipients,
  type Answer,
} from "@/lib/day-before-reminder"
import { needsName } from "@/lib/display-name"
import { shareTokenFor } from "@/lib/email/links"
import { tripShareUrl } from "@/lib/trip-link"
import { buildTripDays } from "@/lib/trip-days"

import { coverPromptAlert, dayBeforeAlert, stopPushAlert } from "@/lib/alerts"
import { isTripKind } from "@/lib/trip-type"
const DAY_MS = 24 * 60 * 60 * 1000

// Postgres "undefined column": a column this code selects has not been migrated in yet.
const UNDEFINED_COLUMN = "42703"

/**
 * Check if a reminder has already been sent
 */
export async function hasReminderBeenSent(
  itineraryId: string,
  userId: string,
  reminderType: ReminderType
): Promise<boolean> {
  const supabase = createServiceRoleClient()

  const { data, error } = await supabase
    .from("itinerary_reminders")
    .select("id")
    .eq("itinerary_id", itineraryId)
    .eq("user_id", userId)
    .eq("reminder_type", reminderType)
    .maybeSingle()

  return !!data && !error
}

/**
 * Record that a reminder was sent
 */
export async function recordReminderSent(
  itineraryId: string,
  userId: string,
  reminderType: ReminderType
): Promise<boolean> {
  const supabase = createServiceRoleClient()

  const { error } = await supabase
    .from("itinerary_reminders")
    .insert({
      itinerary_id: itineraryId,
      user_id: userId,
      reminder_type: reminderType,
    })

  if (error) {
    // Unique constraint violation means it was already recorded
    if (error.code === "23505") {
      return true
    }
    console.error("Error recording reminder:", error)
    return false
  }

  return true
}

/** What the day-before email needs to know about the plan. */
export interface DayBeforePlan {
  startDate: string
  timeZone: string
  slug?: string | null
  location?: string | null
}

/**
 * Send a reminder for a trip or event: the day-before reminder (in-app, push
 * and email) or the post-event cover prompt (in-app and push).
 */
export async function sendCountdownReminder(
  userId: string,
  itineraryId: string,
  itineraryTitle: string,
  reminderType: ReminderType,
  eventType: "event" | "trip" = "event",
  options?: { plan?: DayBeforePlan; sendEmail?: boolean }
): Promise<{ success: boolean; error?: string }> {
  // Use service-role client for cron operations (no user session available)
  const supabase = createServiceRoleClient()

  // Atomically insert the reminder record first to prevent duplicates.
  // The unique index ensures only one row can exist per (itinerary_id, user_id, reminder_type),
  // so concurrent cron runs won't both proceed past this point.
  const { error: insertError } = await supabase
    .from("itinerary_reminders")
    .insert({
      itinerary_id: itineraryId,
      user_id: userId,
      reminder_type: reminderType,
    })

  if (insertError) {
    if (insertError.code === "23505") {
      return { success: true } // Already sent
    }
    console.error("Error inserting countdown reminder record:", insertError)
    return { success: false, error: insertError.message }
  }

  // Check user's notification preferences
  const prefs = await getUserNotificationPreferences(userId, supabase)
  if (!prefs.tripReminders) {
    return { success: true } // User has disabled trip reminders
  }

  // No emoji, no exclamation marks. Only "1_day" and the cover prompt are
  // generated now; the fallback covers a type sent by hand.
  const timeLabel = REMINDER_LABELS[reminderType]
  const { title, message } =
    reminderType === "post_event_cover"
      ? coverPromptAlert({ title: itineraryTitle, kind: eventType })
      : reminderType === "1_day"
        ? dayBeforeAlert({ title: itineraryTitle, kind: eventType })
        : { title: `"${itineraryTitle}" starts in ${timeLabel}`, message: `your ${eventType} starts in ${timeLabel}.` }

  // Send in-app notification
  const result = await createNotification({
    userId,
    type: "system_message" as NotificationType,
    title,
    message,
    linkUrl: `/event/${itineraryId}`,
    metadata: {
      reminderType,
      itineraryId,
      itineraryTitle,
    },
  }, supabase)

  // Send push notification if user has push enabled
  if (prefs.push) {
    try {
      await sendPushNotification(userId, {
        title,
        body: message,
        url: `/event/${itineraryId}`,
        tag: `reminder-${itineraryId}-${reminderType}`,
      })
    } catch (pushError) {
      console.error("Failed to send push notification:", pushError)
    }
  }

  // The day-before reminder is the only reminder that is emailed.
  if (reminderType === "1_day" && options?.plan && options.sendEmail !== false && prefs.email) {
    try {
      await sendDayBeforeEmail(supabase, userId, itineraryId, itineraryTitle, eventType, options.plan)
    } catch (emailError) {
      console.error("Failed to send reminder email:", emailError)
      // Don't fail the whole operation if email fails
    }
  }

  return result
}

async function sendDayBeforeEmail(
  supabase: ReturnType<typeof createServiceRoleClient>,
  userId: string,
  itineraryId: string,
  itineraryTitle: string,
  kind: "trip" | "event",
  plan: DayBeforePlan,
): Promise<void> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("email, name")
    .eq("id", userId)
    .single()

  // Fall back to auth.users if profiles.email is missing (e.g. OAuth signups)
  let recipientEmail = profile?.email ?? null
  if (!recipientEmail) {
    const { data: authUser } = await supabase.auth.admin.getUserById(userId)
    recipientEmail = authUser?.user?.email ?? null
  }
  if (!recipientEmail) {
    console.warn(`[reminder] No email found for user ${userId}, skipping email notification`)
    return
  }
  // Greet by a name the person gave, never one made from their email.
  const name = needsName(profile?.name, recipientEmail) ? null : profile?.name

  const { data: activities } = await supabase
    .from("activities")
    .select("id, title, start_time, location, description, day, order_index, created_at")
    .eq("itinerary_id", itineraryId)

  // Story 63: the reminder goes only to the owner and people who said "i'm in"
  // or "maybe", so it carries the exact addresses.
  const { data: exact } = await supabase.from("stop_addresses").select("activity_id, address").eq("itinerary_id", itineraryId)
  const addresses = addressMap(exact)
  // Story 90: and the notes (stop_notes), for the same reason.
  const { data: noteRows } = await supabase.from("stop_notes").select("activity_id, note").eq("itinerary_id", itineraryId)
  const notes = noteMap(noteRows).stops
  const withAddresses = (activities ?? []).map((a: any) => ({
    ...a,
    ...(addresses[a.id] ? { location: addresses[a.id] } : {}),
    ...(notes[a.id] ? { description: notes[a.id] } : {}),
  }))

  const firstDay = buildTripDays(withAddresses, kind === "trip", plan.startDate, plan.timeZone)[0]
  const origin = APP_URL.replace(/\/$/, "")

  await sendCountdownReminderEmail({
    email: recipientEmail,
    itineraryId,
    name,
    title: itineraryTitle,
    kind,
    date: calendarDateText(plan.startDate),
    place: plan.location,
    stops: (firstDay?.activities ?? []).map((stop: any) => ({
      title: stop.title,
      time: stop.time,
      location: stop.location,
    })),
    // Story 89: people on the plan get its share link, which never changes.
    planUrl: tripShareUrl({ id: itineraryId, slug: plan.slug, shareToken: await shareTokenFor(itineraryId) }, origin),
    printUrl: `${origin}/itinerary/${itineraryId}/print`,
  })
}

/** "i'm in" / "maybe" answers for these plans, by plan. */
async function answersByPlan(
  supabase: ReturnType<typeof createServiceRoleClient>,
  itineraryIds: string[],
): Promise<Map<string, Answer[]>> {
  const byPlan = new Map<string, Answer[]>()
  if (itineraryIds.length === 0) return byPlan
  const { data, error } = await supabase
    .from("itinerary_invitations")
    .select("itinerary_id, invitee_id, status")
    .in("itinerary_id", itineraryIds)
    .in("status", ["accepted", "tentative"])
    .is("removed_at", null)
  if (error) console.error("Error fetching answers for reminders:", error)
  for (const row of data ?? []) {
    const list = byPlan.get(row.itinerary_id) ?? []
    list.push({ invitee_id: row.invitee_id, status: row.status })
    byPlan.set(row.itinerary_id, list)
  }
  return byPlan
}

/**
 * Get all attendees for an itinerary (including the owner)
 */
async function getItineraryAttendeeIds(
  supabase: ReturnType<typeof createServiceRoleClient>,
  itineraryId: string,
  ownerId: string
): Promise<string[]> {
  const { data: attendees } = await supabase
    .from("itinerary_attendees")
    .select("user_id")
    .eq("itinerary_id", itineraryId)

  if (attendees && attendees.length > 0) {
    // itinerary_attendees already includes the owner (role='owner')
    return [...new Set(attendees.map((a) => a.user_id))]
  }

  // Fallback: if no attendees rows exist, at least notify the owner
  return [ownerId]
}

export interface DayBeforeReminder {
  itineraryId: string
  userId: string
  title: string
  reminderType: ReminderType
  kind: "trip" | "event"
  plan: DayBeforePlan
}

/**
 * The day-before reminders due now (story 43): one per trip or event, to the
 * owner and everyone who answered "i'm in" or "maybe", at 9am on each
 * recipient's clock the day before. Plans with no date get none.
 * Called every minute by the cron; reminders already sent are left out.
 */
export async function getItinerariesNeedingReminders(now: Date = new Date()): Promise<DayBeforeReminder[]> {
  const supabase = createServiceRoleClient()

  // start_date is a calendar date. Anyone, anywhere, whose "tomorrow" it is
  // has it within a day either side of the server's UTC date.
  const from = new Date(now.getTime() - DAY_MS).toISOString().split("T")[0]
  const to = new Date(now.getTime() + 2 * DAY_MS).toISOString().split("T")[0]

  const { data: itineraries, error } = await supabase
    .from("itineraries")
    .select("id, user_id, title, kind, slug, start_date, end_date, timezone, location")
    .eq("countdown_reminders_enabled", true)
    .not("start_date", "is", null)
    .gte("start_date", from)
    .lte("start_date", to)

  if (error || !itineraries || itineraries.length === 0) {
    if (error) console.error("Error fetching itineraries for reminders:", error)
    return []
  }

  const ids = itineraries.map((it) => it.id)
  const answers = await answersByPlan(supabase, ids)

  // Who already had theirs.
  const { data: sentRows } = await supabase
    .from("itinerary_reminders")
    .select("itinerary_id, user_id")
    .in("itinerary_id", ids)
    .eq("reminder_type", "1_day")
    .is("activity_id", null)
  const sent = new Set((sentRows ?? []).map((r) => `${r.itinerary_id}:${r.user_id}`))

  const candidates = itineraries.flatMap((it) =>
    dayBeforeRecipients(it.user_id, answers.get(it.id))
      .filter((userId) => !sent.has(`${it.id}:${userId}`))
      .map((userId) => ({ it, userId })),
  )
  if (candidates.length === 0) return []

  // Each person's picked time zone, if they picked one.
  const userIds = [...new Set(candidates.map((c) => c.userId))]
  const { data: prefRows } = await supabase
    .from("user_preferences")
    .select("user_id, language_preferences")
    .in("user_id", userIds)
  const prefsByUser = new Map((prefRows ?? []).map((r) => [r.user_id, r.language_preferences]))

  const due: DayBeforeReminder[] = []
  for (const { it, userId } of candidates) {
    const zone = recipientTimeZone(prefsByUser.get(userId), it.timezone)
    if (!isDayBeforeReminderDue(it.start_date, zone, now)) continue
    due.push({
      itineraryId: it.id,
      userId,
      title: it.title,
      reminderType: "1_day",
      kind: isTripKind(it.kind, it.start_date, it.end_date) ? "trip" : "event",
      plan: {
        startDate: it.start_date,
        timeZone: resolveTimeZone(it.timezone),
        slug: it.slug,
        location: it.location ?? null,
      },
    })
  }
  return due
}

/**
 * The stop pushes due now (story 43): one push per stop, 20 minutes before
 * it, only for stops with a real time, to the owner and everyone who
 * answered "i'm in".
 */
export async function getActivitiesNeedingReminders(now: Date = new Date()): Promise<{
  activityId: string
  activityTitle: string
  itineraryId: string
  itineraryTitle: string
  userId: string
  startTime: Date
  reminderType: ReminderType
}[]> {
  const supabase = createServiceRoleClient()

  // The 20-minute push lands anywhere within 90 seconds of 20 minutes out.
  const windowStart = new Date(now.getTime() + 15 * 60 * 1000)
  const windowEnd = new Date(now.getTime() + 25 * 60 * 1000)

  const { data: activities, error } = await supabase
    .from("activities")
    .select(`
      id, title, start_time, created_at, itinerary_id,
      itineraries!inner(title, user_id, countdown_reminders_enabled)
    `)
    .eq("itineraries.countdown_reminders_enabled", true)
    .gte("start_time", windowStart.toISOString())
    .lte("start_time", windowEnd.toISOString())

  if (error || !activities) {
    console.error("Error fetching activities for reminders:", error)
    return []
  }

  const timed = activities.filter((activity) => {
    if (!activity.start_time) return false
    const startTime = new Date(activity.start_time)
    const createdAt = activity.created_at ? new Date(activity.created_at) : null
    if (isUntimedActivity(startTime, createdAt)) return false
    return isStopPushDue(startTime.getTime() - now.getTime())
  })
  if (timed.length === 0) return []

  const answers = await answersByPlan(supabase, [...new Set(timed.map((a) => a.itinerary_id))])

  return timed.flatMap((activity) => {
    const itinerary = activity.itineraries as any
    return stopPushRecipients(itinerary.user_id, answers.get(activity.itinerary_id)).map((userId) => ({
      activityId: activity.id,
      activityTitle: activity.title,
      itineraryId: activity.itinerary_id,
      itineraryTitle: itinerary?.title || "your plan",
      userId,
      startTime: new Date(activity.start_time),
      reminderType: STOP_PUSH_TYPE as ReminderType,
    }))
  })
}

/**
 * The one push a stop gets, 20 minutes before it. Push only: no in-app
 * alert row and no email. The itinerary_reminders row keeps it to one.
 */
export async function sendActivityReminder(
  userId: string,
  itineraryId: string,
  activityId: string,
  activityTitle: string,
  itineraryTitle: string,
  reminderType: ReminderType = STOP_PUSH_TYPE,
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()

  const { error: insertError } = await supabase
    .from("itinerary_reminders")
    .insert({
      itinerary_id: itineraryId,
      user_id: userId,
      activity_id: activityId,
      reminder_type: reminderType,
    })

  if (insertError) {
    // Unique constraint violation means reminder was already recorded — skip
    if (insertError.code === "23505") {
      return { success: true }
    }
    console.error("Error inserting activity reminder record:", insertError)
    return { success: false, error: insertError.message }
  }

  const prefs = await getUserNotificationPreferences(userId, supabase)
  if (!prefs.tripReminders || !prefs.push) {
    return { success: true }
  }

  const { title, message } = stopPushAlert({ stop: activityTitle, title: itineraryTitle })
  try {
    await sendPushNotification(userId, {
      title,
      body: message,
      url: `/event/${itineraryId}`,
      tag: `activity-${activityId}-${reminderType}`,
    })
  } catch (pushError) {
    console.error("Failed to send activity push notification:", pushError)
    return { success: false, error: "push failed" }
  }
  return { success: true }
}

/**
 * Get itineraries that need post-event cover update prompts
 */
export async function getItinerariesNeedingCoverPrompt(): Promise<{
  itineraryId: string
  userId: string
  title: string
}[]> {
  const supabase = createServiceRoleClient()
  const now = new Date()

  // end_date is a calendar date in the trip's own timezone. Fetch a window
  // wide enough for any timezone, then decide per trip on its own calendar.
  const latestEndDate = now.toISOString().split("T")[0]
  const earliestEndDate = new Date(now.getTime() - 4 * DAY_MS).toISOString().split("T")[0]

  // Get unprompted itineraries that ended recently
  // (the timezone column is added by migration 079, which may not have been applied yet)
  let itineraries: any[] | null = null

  const { data, error } = await supabase
    .from("itineraries")
    .select("id, user_id, title, end_date, timezone")
    .eq("cover_update_prompted", false)
    .lte("end_date", latestEndDate)
    .gte("end_date", earliestEndDate)

  if (error?.code === UNDEFINED_COLUMN) {
    const fallback = await supabase
      .from("itineraries")
      .select("id, user_id, title, end_date")
      .eq("cover_update_prompted", false)
      .lte("end_date", latestEndDate)
      .gte("end_date", earliestEndDate)

    if (fallback.error || !fallback.data) {
      console.error("Error fetching itineraries for cover prompts:", fallback.error)
      return []
    }
    itineraries = fallback.data
  } else if (error || !data) {
    console.error("Error fetching itineraries for cover prompts:", error)
    return []
  } else {
    itineraries = data
  }

  // Send cover prompts to all attendees, not just the owner
  const results: { itineraryId: string; userId: string; title: string }[] = []
  for (const it of itineraries) {
    // Only once the trip's last day is over where the trip is
    if (!isCoverPromptDue(it.end_date, it.timezone)) continue

    const attendeeIds = await getItineraryAttendeeIds(supabase, it.id, it.user_id)
    for (const userId of attendeeIds) {
      results.push({
        itineraryId: it.id,
        userId,
        title: it.title,
      })
    }
  }

  return results
}

/**
 * Record that an itinerary's cover prompt went out, so the cron stops
 * reconsidering it. Uses the service role: cron requests carry no user
 * session, so a cookie-based client cannot update the row.
 */
export async function markCoverUpdatePrompted(itineraryId: string): Promise<void> {
  const supabase = createServiceRoleClient()

  const { error } = await supabase
    .from("itineraries")
    .update({ cover_update_prompted: true })
    .eq("id", itineraryId)

  if (error) {
    console.error("Error marking itinerary as cover-prompted:", error)
  }
}
