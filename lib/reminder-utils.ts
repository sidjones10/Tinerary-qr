// Pure utility functions for reminders - safe to import in client components.
// Server-side functions (Supabase queries) live in reminder-service.ts.

import { calendarDaysBetween, dateInTimeZone, resolveTimeZone, zonedTimeToUtc } from "@/lib/timezone"

// Reminder intervals in milliseconds
export const REMINDER_INTERVALS = {
  "5_days": 5 * 24 * 60 * 60 * 1000,      // 5 days
  "2_days": 2 * 24 * 60 * 60 * 1000,      // 2 days
  "1_day": 1 * 24 * 60 * 60 * 1000,       // 1 day
  "15_hours": 15 * 60 * 60 * 1000,         // 15 hours
  "10_hours": 10 * 60 * 60 * 1000,         // 10 hours
  "5_hours": 5 * 60 * 60 * 1000,           // 5 hours
  "2_hours": 2 * 60 * 60 * 1000,           // 2 hours
  "45_minutes": 45 * 60 * 1000,            // 45 minutes
  "20_minutes": 20 * 60 * 1000,            // 20 minutes
  "10_minutes": 10 * 60 * 1000,            // 10 minutes
  "5_minutes": 5 * 60 * 1000,              // 5 minutes
  "started": 0,                            // Event started
} as const

export type ReminderType = keyof typeof REMINDER_INTERVALS | "post_event_cover"

// How long after the start time the "started" reminder can still be sent.
// Wide enough that a 1-minute cron always lands inside it.
export const STARTED_WINDOW_MS = 3 * 60 * 1000

// Human readable labels for reminder types
export const REMINDER_LABELS: Record<ReminderType, string> = {
  "5_days": "5 days",
  "2_days": "2 days",
  "1_day": "1 day",
  "15_hours": "15 hours",
  "10_hours": "10 hours",
  "5_hours": "5 hours",
  "2_hours": "2 hours",
  "45_minutes": "45 minutes",
  "20_minutes": "20 minutes",
  "10_minutes": "10 minutes",
  "5_minutes": "5 minutes",
  "started": "started",
  "post_event_cover": "post event",
}

/**
 * The reminders a trip or event sends: one, the day before (at 9am on the
 * recipient's clock, see lib/day-before-reminder.ts). Stops get one push,
 * "20_minutes". The other types stay in REMINDER_INTERVALS because rows of
 * those types already exist; nothing new is generated for them.
 */
export const SENT_REMINDER_TYPES: readonly ReminderType[] = ["1_day"]

/** The reminder due now for something starting in `millisUntilStart`, if any. */
export function reminderToSend(millisUntilStart: number): ReminderType | null {
  const type = getReminderTypeForTime(millisUntilStart)
  return type && SENT_REMINDER_TYPES.includes(type) ? type : null
}

/**
 * Get the appropriate reminder type based on time until event
 */
export function getReminderTypeForTime(millisUntilStart: number): ReminderType | null {
  // Sorted from longest to shortest
  const intervals = Object.entries(REMINDER_INTERVALS)
    .filter(([key]) => key !== "started")
    .sort(([, a], [, b]) => b - a)

  for (const [type, interval] of intervals) {
    // Tolerance must be wide enough that a 1-minute cron will land inside it.
    // Use the larger of 10% of the interval or 90 seconds (> 1 cron tick).
    const tolerance = Math.max(interval * 0.1, 90 * 1000)
    if (Math.abs(millisUntilStart - interval) <= tolerance) {
      return type as ReminderType
    }
  }

  // Check if event just started (within 3 minutes of start time)
  if (millisUntilStart <= 0 && millisUntilStart >= -STARTED_WINDOW_MS) {
    return "started"
  }

  return null
}

/**
 * Format time remaining for display
 */
export function formatTimeRemaining(millisUntilStart: number): string {
  if (millisUntilStart <= 0) {
    return "started"
  }

  const days = Math.floor(millisUntilStart / (24 * 60 * 60 * 1000))
  const hours = Math.floor((millisUntilStart % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
  const minutes = Math.floor((millisUntilStart % (60 * 60 * 1000)) / (60 * 1000))

  if (days > 0) {
    return `${days} day${days > 1 ? 's' : ''}`
  } else if (hours > 0) {
    return `${hours} hour${hours > 1 ? 's' : ''}`
  } else {
    return `${minutes} minute${minutes > 1 ? 's' : ''}`
  }
}

/**
 * Get upcoming reminders for an itinerary (for display purposes)
 */
export function getUpcomingReminders(startDate: Date): { type: ReminderType; time: Date }[] {
  const now = new Date()
  const reminders: { type: ReminderType; time: Date }[] = []

  for (const [type, interval] of Object.entries(REMINDER_INTERVALS)) {
    if (type === "started") continue

    const reminderTime = new Date(startDate.getTime() - interval)
    if (reminderTime > now) {
      reminders.push({
        type: type as ReminderType,
        time: reminderTime,
      })
    }
  }

  // Sort by time (earliest first)
  return reminders.sort((a, b) => a.time.getTime() - b.time.getTime())
}

/**
 * Check if post-event cover update should be prompted (1 day after event ends)
 */
export function shouldPromptCoverUpdate(endDate: Date): boolean {
  const now = new Date()
  const oneDayAfterEnd = new Date(endDate.getTime() + 24 * 60 * 60 * 1000)
  const twoDaysAfterEnd = new Date(endDate.getTime() + 2 * 24 * 60 * 60 * 1000)

  return now >= oneDayAfterEnd && now < twoDaysAfterEnd
}

/**
 * The instant an itinerary starts. `start_date` and `time` are wall-clock
 * values with no offset, so they are read in the itinerary's own timezone
 * (the app default when none was saved). Without a time, the start is
 * midnight on the start date.
 */
export function getItineraryStartTime(
  startDate: string | null | undefined,
  time: string | null | undefined,
  timeZone: string | null | undefined,
): Date {
  return zonedTimeToUtc(startDate, time, resolveTimeZone(timeZone))
}

/**
 * Whether an itinerary is due its post-event cover prompt: the day after it
 * ends, or the day after that, counted on the itinerary's own calendar so an
 * evening event is not treated as over while it is still happening.
 */
export function isCoverPromptDue(
  endDate: string | null | undefined,
  timeZone: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!endDate) return false
  const today = dateInTimeZone(now, resolveTimeZone(timeZone))
  const daysSinceEnd = calendarDaysBetween(endDate, today)
  return daysSinceEnd === 1 || daysSinceEnd === 2
}

/**
 * Activities saved without a time are stored with the moment they were saved
 * as their start_time. They have no real start, so they must not get a
 * "starting now" reminder the instant they are created.
 */
export function isUntimedActivity(startTime: Date, createdAt: Date | null): boolean {
  if (!createdAt || Number.isNaN(createdAt.getTime())) return false
  return Math.abs(startTime.getTime() - createdAt.getTime()) < 5 * 1000
}
