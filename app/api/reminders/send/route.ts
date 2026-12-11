import { NextRequest, NextResponse } from "next/server"
import {
  getItinerariesNeedingReminders,
  getActivitiesNeedingReminders,
  sendActivityReminder,
  getItinerariesNeedingCoverPrompt,
  markCoverUpdatePrompted,
  sendCountdownReminder,
} from "@/lib/reminder-service"
import { requireCron } from "@/lib/auth/require-cron"

// Called every minute by Supabase pg_cron via pg_net (see migration 049).
// Previously used Vercel Cron, which was limited in frequency/count.

export async function POST(request: NextRequest) {
  try {
    const unauthorized = requireCron(request)
    if (unauthorized) return unauthorized

    const results = {
      countdownReminders: { sent: 0, failed: 0, errors: [] as string[] },
      activityReminders: { sent: 0, failed: 0, errors: [] as string[] },
      coverPrompts: { sent: 0, failed: 0, errors: [] as string[] },
    }

    // Send countdown reminders
    const remindersNeeded = await getItinerariesNeedingReminders()
    for (const reminder of remindersNeeded) {
      try {
        const result = await sendCountdownReminder(
          reminder.userId,
          reminder.itineraryId,
          reminder.title,
          reminder.reminderType,
          reminder.kind,
          { plan: reminder.plan }
        )
        if (result.success) {
          results.countdownReminders.sent++
        } else {
          results.countdownReminders.failed++
          if (result.error) {
            results.countdownReminders.errors.push(result.error)
          }
        }
      } catch (error: any) {
        results.countdownReminders.failed++
        results.countdownReminders.errors.push(error.message || "Unknown error")
      }
    }

    // Stops: one push each, 20 minutes before, to people who are in (story 43).
    const stopPushes = await getActivitiesNeedingReminders()
    for (const push of stopPushes) {
      try {
        const result = await sendActivityReminder(
          push.userId,
          push.itineraryId,
          push.activityId,
          push.activityTitle,
          push.itineraryTitle,
          push.reminderType,
        )
        if (result.success) {
          results.activityReminders.sent++
        } else {
          results.activityReminders.failed++
          if (result.error) results.activityReminders.errors.push(result.error)
        }
      } catch (error: any) {
        results.activityReminders.failed++
        results.activityReminders.errors.push(error.message || "Unknown error")
      }
    }

    const coverPromptsNeeded = await getItinerariesNeedingCoverPrompt()
    for (const prompt of coverPromptsNeeded) {
      try {
        const result = await sendCountdownReminder(
          prompt.userId,
          prompt.itineraryId,
          prompt.title,
          "post_event_cover",
          "event"
        )
        if (result.success) {
          results.coverPrompts.sent++

          // Mark the itinerary as prompted
          await markCoverUpdatePrompted(prompt.itineraryId)
        } else {
          results.coverPrompts.failed++
          if (result.error) {
            results.coverPrompts.errors.push(result.error)
          }
        }
      } catch (error: any) {
        results.coverPrompts.failed++
        results.coverPrompts.errors.push(error.message || "Unknown error")
      }
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      results,
    })
  } catch (error: any) {
    console.error("Error in reminder cron job:", error)
    return NextResponse.json(
      { error: error.message || "Failed to send reminders" },
      { status: 500 }
    )
  }
}

// Also support GET for easy testing
export async function GET(request: NextRequest) {
  return POST(request)
}
