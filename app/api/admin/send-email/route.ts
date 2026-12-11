import { NextResponse } from "next/server"
import { createClient, createServiceRoleClient } from "@/utils/supabase/server"
import {
  sendWelcomeEmail,
  sendEventReminderEmail,
  sendCountdownReminderEmail,
  sendEventStartedEmail,
  sendSignInAlertEmail,
  sendAccountDeletionWarningEmail,
  sendEventInviteEmail,
  APP_URL,
} from "@/lib/email-notifications"
import { sendActivityDigestEmail, sendCommentReplyEmail } from "@/lib/activity-emails"
import { rateLimit, getClientIp } from "@/lib/rate-limit"
import { writeAuditLog } from "@/lib/audit-log"
import { isMarketingTemplate } from "@/lib/marketing-emails"

const RATE_LIMIT = { maxRequests: 10, windowSeconds: 60 * 60 }
const MAX_BATCH_SIZE = 500

// Each email type and the sample data used when sending from admin
type EmailType =
  | "welcome"
  | "event_invite"
  | "event_reminder"
  | "countdown_reminder"
  | "event_started"
  | "activity_digest"
  | "comment_reply"
  | "signin_alert"
  | "account_deletion_warning"

async function sendEmailByType(
  emailType: EmailType,
  recipientEmail: string,
  recipientName: string
): Promise<{ success: boolean; error?: string }> {
  switch (emailType) {
    case "welcome":
      return sendWelcomeEmail(recipientEmail, recipientName || "traveler")

    case "event_invite":
      return sendEventInviteEmail(
        recipientEmail,
        recipientName,
        "Sample Event",
        new Date(Date.now() + 7 * 86400000).toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }),
        "Sample Location",
        "Tinerary Admin",
        "sample-event-id"
      )

    case "event_reminder":
      return sendEventReminderEmail(
        recipientEmail,
        recipientName,
        "Your Upcoming Event",
        new Date(Date.now() + 86400000).toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }),
        "Event Location",
        "sample-event-id",
        24
      )

    case "countdown_reminder":
      return sendCountdownReminderEmail({
        email: recipientEmail,
        name: recipientName,
        itineraryTitle: "Sample Trip",
        itineraryId: "sample-id",
        timeRemaining: "2 days",
        eventDate: new Date(Date.now() + 2 * 86400000).toLocaleDateString(
          "en-US",
          { weekday: "long", month: "long", day: "numeric", year: "numeric" }
        ),
        location: "Sample Location",
      })

    case "event_started":
      return sendEventStartedEmail({
        email: recipientEmail,
        name: recipientName,
        itineraryTitle: "Sample Event",
        itineraryId: "sample-id",
        location: "Sample Location",
      })

    case "activity_digest":
      return sendActivityDigestEmail({
        to: recipientEmail,
        itineraryId: "sample-id",
        name: recipientName,
        title: "austin weekend",
        line: "3 people are in, 1 can't. 2 new comments.",
        url: `${APP_URL}/p/austin-weekend`,
      })

    case "comment_reply":
      return sendCommentReplyEmail({
        to: recipientEmail,
        itineraryId: "sample-id",
        commentId: "sample-comment",
        name: recipientName,
        replierName: "dani",
        title: "austin weekend",
        reply: "7pm works for me",
        url: `${APP_URL}/p/austin-weekend`,
      })

    case "signin_alert":
      return sendSignInAlertEmail({
        email: recipientEmail,
        name: recipientName,
        ipAddress: "0.0.0.0",
        userAgent: "Admin Test",
        deviceInfo: "Admin Dashboard",
        revokeToken: "sample-revoke-token",
        signInTime: new Date().toISOString(),
      })

    case "account_deletion_warning":
      return sendAccountDeletionWarningEmail({
        email: recipientEmail,
        name: recipientName,
        username: recipientName,
        deletionDate: new Date(Date.now() + 30 * 86400000).toLocaleDateString(
          "en-US",
          { month: "long", day: "numeric", year: "numeric" }
        ),
        daysRemaining: 30,
      })

    default:
      return { success: false, error: `Unknown email type: ${emailType}` }
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      )
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("is_admin")
      .eq("id", user.id)
      .single()

    if (!profile?.is_admin) {
      return NextResponse.json(
        { success: false, error: "Admin access required" },
        { status: 403 }
      )
    }

    const ip = getClientIp(request)
    const rl = await rateLimit(`admin-send-email:${ip}`, RATE_LIMIT)
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Rate limit exceeded. Try again later." },
        {
          status: 429,
          headers: {
            "Retry-After": String(
              Math.ceil((rl.resetAt - Date.now()) / 1000)
            ),
          },
        }
      )
    }

    const body = await request.json().catch(() => ({}))
    const {
      emailType,
      recipientIds,
      sendToAll = false,
      dryRun = false,
    }: {
      emailType: EmailType
      recipientIds?: string[]
      sendToAll?: boolean
      dryRun?: boolean
    } = body

    if (!emailType) {
      return NextResponse.json(
        { success: false, error: "emailType is required" },
        { status: 400 }
      )
    }

    // Marketing emails never go out one by one from here: that skipped the
    // marketing-emails-on check and the unsubscribe footer (story 47).
    if (isMarketingTemplate(emailType) || emailType === ("summer_planning" as EmailType)) {
      return NextResponse.json(
        {
          success: false,
          error: "marketing emails go through the bulk email steps only, and they're paused for now",
        },
        { status: 400 }
      )
    }

    // Emailing everyone goes through /api/admin/bulk-email only, which needs
    // a preview, a test to yourself and the recipient count typed back.
    if (sendToAll) {
      return NextResponse.json(
        {
          success: false,
          error: "to email everyone, use the bulk email steps",
        },
        { status: 400 }
      )
    }

    if (!recipientIds || recipientIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "pick at least one recipient" },
        { status: 400 }
      )
    }

    // Fetch recipients. Admins' own sessions only see masked addresses
    // (story 81), so the addresses to send to are read with the service role.
    let query = createServiceRoleClient()
      .from("profiles")
      .select("id, email, name, username")
      .not("email", "is", null)

    query = query.in("id", recipientIds)

    query = query.limit(MAX_BATCH_SIZE)

    const { data: users, error: fetchError } = await query

    if (fetchError) {
      return NextResponse.json(
        {
          success: false,
          error: "Failed to fetch users",
          details: fetchError.message,
        },
        { status: 500 }
      )
    }

    if (!users || users.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No users found to send to",
        stats: { total: 0, sent: 0, failed: 0 },
      })
    }

    if (dryRun) {
      return NextResponse.json({
        success: true,
        message: "Dry run - no emails sent",
        stats: { total: users.length, wouldSend: users.length },
        users: users.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name || u.username,
        })),
      })
    }

    const results = {
      sent: 0,
      failed: 0,
      errors: [] as { email: string; error: string }[],
    }

    for (const u of users) {
      if (!u.email) continue

      const displayName = u.name || u.username || "traveler"
      const result = await sendEmailByType(emailType, u.email, displayName)

      if (result.success) {
        results.sent++
      } else {
        results.failed++
        results.errors.push({
          email: u.email,
          error: result.error || "Unknown error",
        })
      }

      // Small delay between emails to avoid rate limiting
      if (users.length > 1) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    await writeAuditLog({
      actor_id: user.id,
      action: "send_email",
      ip_address: ip,
      metadata: {
        emailType,
        recipientCount: users.length,
        sent: results.sent,
        failed: results.failed,
      },
    })

    return NextResponse.json({
      success: true,
      message: `Sent ${results.sent} ${emailType} emails`,
      stats: {
        total: users.length,
        sent: results.sent,
        failed: results.failed,
      },
      errors: results.errors.length > 0 ? results.errors : undefined,
    })
  } catch (error: unknown) {
    console.error("Send email error:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    )
  }
}
