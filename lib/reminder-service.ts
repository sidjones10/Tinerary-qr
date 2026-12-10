import { createServiceRoleClient } from "@/lib/supabase/server"
import { createNotification, NotificationType, getUserNotificationPreferences } from "@/lib/notification-service"
import { sendCountdownReminderEmail, sendEventStartedEmail } from "@/lib/email-notifications"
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
import {
  REMINDER_LABELS,
  STARTED_WINDOW_MS,
  getItineraryStartTime,
  isCoverPromptDue,
  isUntimedActivity,
} from "@/lib/reminder-utils"
import { resolveTimeZone } from "@/lib/timezone"

import { coverPromptAlert, dayBeforeAlert } from "@/lib/alerts"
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

/**
 * Send a countdown reminder notification (in-app + email)
 */
export async function sendCountdownReminder(
  userId: string,
  itineraryId: string,
  itineraryTitle: string,
  reminderType: ReminderType,
  eventType: "event" | "trip" = "event",
  options?: {
    eventDate?: string
    timeZone?: string
    location?: string
    sendEmail?: boolean
  }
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
        : reminderType === "started"
          ? { title: `"${itineraryTitle}" has started`, message: `your ${eventType} is happening now.` }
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

  // Also send email if enabled (default: send for major milestones)
  const emailEligibleTypes = ["1_day"]
  const shouldSendEmail = options?.sendEmail !== false &&
    prefs.email &&
    emailEligibleTypes.includes(reminderType)

  if (!shouldSendEmail && prefs.email && options?.sendEmail !== false) {
    console.log(`[reminder] Skipping email for type "${reminderType}" (not in email-eligible types)`)
  }

  if (shouldSendEmail) {
    try {
      const supabase = createServiceRoleClient()
      const { data: profile } = await supabase
        .from("profiles")
        .select("email, name")
        .eq("id", userId)
        .single()

      // Fall back to auth.users if profiles.email is missing (e.g. OAuth signups)
      let recipientEmail = profile?.email
      let recipientName = profile?.name

      if (!recipientEmail) {
        const { data: authUser } = await supabase.auth.admin.getUserById(userId)
        recipientEmail = authUser?.user?.email ?? null
        if (!recipientName) {
          recipientName = authUser?.user?.user_metadata?.name ?? null
        }
      }

      if (recipientEmail) {
        if (reminderType === "started") {
          await sendEventStartedEmail({
            email: recipientEmail,
            name: recipientName || undefined,
            itineraryTitle,
            itineraryId,
            location: options?.location,
            eventType,
          })
        } else {
          await sendCountdownReminderEmail({
            email: recipientEmail,
            name: recipientName || undefined,
            itineraryTitle,
            itineraryId,
            timeRemaining: timeLabel,
            eventDate: options?.eventDate || new Date().toISOString(),
            timeZone: options?.timeZone,
            location: options?.location,
            eventType,
          })
        }
      } else {
        console.warn(`[reminder] No email found for user ${userId}, skipping email notification`)
      }
    } catch (emailError) {
      console.error("Failed to send reminder email:", emailError)
      // Don't fail the whole operation if email fails
    }
  }

  return result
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

/**
 * Get all itineraries that need reminders sent
 * This should be called by a cron job
 */
export async function getItinerariesNeedingReminders(): Promise<{
  itineraryId: string
  userId: string
  title: string
  startDate: Date
  timeZone: string
  location: string | null
  reminderType: ReminderType
  kind: "trip" | "event"
}[]> {
  const { reminderToSend } = await import("@/lib/reminder-utils")
  const supabase = createServiceRoleClient()
  const now = new Date()

  // start_date is a calendar date in the trip's own timezone, which can be a
  // day behind the server's UTC date. Fetch from two days back and decide on
  // the exact start instant below.
  const earliestStartDate = new Date(now.getTime() - 2 * DAY_MS).toISOString().split("T")[0]

  // Try selecting with the time and timezone columns first; fall back without them
  // (added by migrations 048 and 079, which may not have been applied yet)
  let itineraries: any[] | null = null
  let hasTimeColumns = true

  const { data, error } = await supabase
    .from("itineraries")
    .select("id, user_id, title, kind, start_date, end_date, time, timezone, location")
    .eq("countdown_reminders_enabled", true)
    .gte("start_date", earliestStartDate)
    .order("start_date", { ascending: true })

  if (error) {
    // If the error is about a time column not existing, retry without them
    if (error.message?.includes("time") || error.code === UNDEFINED_COLUMN) {
      hasTimeColumns = false
      const fallback = await supabase
        .from("itineraries")
        .select("id, user_id, title, start_date, end_date, location")
        .eq("countdown_reminders_enabled", true)
        .gte("start_date", earliestStartDate)
        .order("start_date", { ascending: true })

      if (fallback.error || !fallback.data) {
        console.error("Error fetching itineraries for reminders:", fallback.error)
        return []
      }
      itineraries = fallback.data
    } else {
      console.error("Error fetching itineraries for reminders:", error)
      return []
    }
  } else {
    itineraries = data
  }

  if (!itineraries) {
    return []
  }

  // Day-based reminder types that work even without a specific time
  const dayBasedReminders = new Set(["5_days", "2_days", "1_day"])

  const remindersNeeded: {
    itineraryId: string
    userId: string
    title: string
    startDate: Date
    timeZone: string
    location: string | null
    reminderType: ReminderType
    kind: "trip" | "event"
  }[] = []

  for (const itinerary of itineraries) {
    // Combine start_date + time ("HH:MM", e.g. "14:30") into the actual event
    // instant, read in the trip's timezone. No time set means start of day.
    const timeValue = hasTimeColumns ? itinerary.time : null
    const timeZone = resolveTimeZone(hasTimeColumns ? itinerary.timezone : null)
    const startDate = getItineraryStartTime(itinerary.start_date, timeValue, timeZone)
    if (Number.isNaN(startDate.getTime())) continue

    const millisUntilStart = startDate.getTime() - now.getTime()
    // One reminder per trip or event: the day before it starts.
    const reminderType = reminderToSend(millisUntilStart)

    // If no time is set, only send day-based reminders (5d, 2d, 1d)
    // Skip hour/minute reminders since we don't know the actual time
    if (reminderType && !timeValue && !dayBasedReminders.has(reminderType) && reminderType !== "started") {
      continue
    }

    if (reminderType) {
      // Send reminders to all attendees, not just the owner
      const attendeeIds = await getItineraryAttendeeIds(supabase, itinerary.id, itinerary.user_id)
      for (const userId of attendeeIds) {
        remindersNeeded.push({
          itineraryId: itinerary.id,
          userId,
          title: itinerary.title,
          startDate,
          timeZone,
          location: itinerary.location ?? null,
          reminderType,
          kind: isTripKind(itinerary.kind, itinerary.start_date, itinerary.end_date) ? "trip" : "event",
        })
      }
    }
  }

  return remindersNeeded
}

/**
 * Get activities/stops that need reminders sent
 * Activities have their own start_time (TIMESTAMPTZ), so we can send
 * precise reminders (45m, 20m, 5m) regardless of whether the itinerary
 * has a time set.
 */
export async function getActivitiesNeedingReminders(): Promise<{
  activityId: string
  activityTitle: string
  itineraryId: string
  itineraryTitle: string
  userId: string
  startTime: Date
  reminderType: ReminderType
}[]> {
  const { getReminderTypeForTime } = await import("@/lib/reminder-utils")
  const supabase = createServiceRoleClient()
  const now = new Date()

  // Only check activities that start within the next 5 days (no need to scan further)
  const fiveDaysFromNow = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000)

  // Reach back over the "started" window so an activity can still be
  // announced in the minutes right after it begins.
  const startedWindowStart = new Date(now.getTime() - STARTED_WINDOW_MS)

  const { data: activities, error } = await supabase
    .from("activities")
    .select(`
      id, title, start_time, created_at, itinerary_id, user_id,
      itineraries!inner(title, countdown_reminders_enabled)
    `)
    .eq("itineraries.countdown_reminders_enabled", true)
    .gte("start_time", startedWindowStart.toISOString())
    .lte("start_time", fiveDaysFromNow.toISOString())
    .order("start_time", { ascending: true })

  if (error || !activities) {
    console.error("Error fetching activities for reminders:", error)
    return []
  }

  // For activities, use shorter reminder intervals: 45m, 20m, 10m, 5m, started
  const activityReminderTypes = new Set([
    "45_minutes", "20_minutes", "10_minutes", "5_minutes", "started"
  ])

  const remindersNeeded: {
    activityId: string
    activityTitle: string
    itineraryId: string
    itineraryTitle: string
    userId: string
    startTime: Date
    reminderType: ReminderType
  }[] = []

  for (const activity of activities) {
    if (!activity.start_time) continue

    const startTime = new Date(activity.start_time)
    const createdAt = activity.created_at ? new Date(activity.created_at) : null
    if (isUntimedActivity(startTime, createdAt)) continue

    const millisUntilStart = startTime.getTime() - now.getTime()
    const reminderType = getReminderTypeForTime(millisUntilStart)

    // Only send activity-appropriate reminders (short-range)
    if (reminderType && activityReminderTypes.has(reminderType)) {
      const itinerary = activity.itineraries as any
      // Send to all attendees, not just the activity creator
      const attendeeIds = await getItineraryAttendeeIds(supabase, activity.itinerary_id, activity.user_id)
      for (const userId of attendeeIds) {
        remindersNeeded.push({
          activityId: activity.id,
          activityTitle: activity.title,
          itineraryId: activity.itinerary_id,
          itineraryTitle: itinerary?.title || "your event",
          userId,
          startTime,
          reminderType,
        })
      }
    }
  }

  return remindersNeeded
}

/**
 * Send a reminder for an individual activity/stop
 */
export async function sendActivityReminder(
  userId: string,
  itineraryId: string,
  activityId: string,
  activityTitle: string,
  itineraryTitle: string,
  reminderType: ReminderType,
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()

  // Atomically insert the reminder record first to prevent duplicates.
  // The unique index on (itinerary_id, user_id, reminder_type, activity_id)
  // ensures only one row can exist, so concurrent cron runs won't both proceed.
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

  // Check user preferences
  const prefs = await getUserNotificationPreferences(userId, supabase)
  if (!prefs.tripReminders) {
    return { success: true }
  }

  const timeLabel = REMINDER_LABELS[reminderType]
  let title: string
  let message: string

  if (reminderType === "started") {
    title = `"${activityTitle}" is starting now`
    message = `in "${itineraryTitle}".`
  } else {
    title = `"${activityTitle}" starts in ${timeLabel}`
    message = `in "${itineraryTitle}".`
  }

  const result = await createNotification({
    userId,
    type: "system_message" as NotificationType,
    title,
    message,
    linkUrl: `/event/${itineraryId}`,
    metadata: {
      reminderType,
      itineraryId,
      activityId,
      activityTitle,
    },
  }, supabase)

  // Send push notification if user has push enabled
  if (prefs.push) {
    try {
      await sendPushNotification(userId, {
        title,
        body: message,
        url: `/event/${itineraryId}`,
        tag: `activity-${activityId}-${reminderType}`,
      })
    } catch (pushError) {
      console.error("Failed to send activity push notification:", pushError)
    }
  }

  return result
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
