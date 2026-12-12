import { NextRequest, NextResponse } from "next/server"
import { createClient, createServiceRoleClient } from "@/lib/supabase/server"
import { createNotification } from "@/lib/notification-service"
import { sendInviteEmail } from "@/lib/email-notifications"
import { firstStopNames } from "@/lib/invite-email"
import { shownName } from "@/lib/display-name"
import { fetchTripOwner } from "@/lib/trip-owner"
import { shareTokenFor } from "@/lib/email/links"
import { tripShareUrl } from "@/lib/trip-link"
import { sendInvitationSMS, formatPhoneNumber } from "@/backend/services/twilio"
import { computeInvitationExpiry } from "@/lib/invitation-expiry"

import { inviteAlert } from "@/lib/alerts"
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

/**
 * Determine whether a contact string is a phone number or email.
 * Phone numbers start with '+' or are purely digits (with optional dashes/spaces/parens).
 */
function isPhoneNumber(contact: string): boolean {
  if (contact.startsWith("+")) return true
  const digitsOnly = contact.replace(/[\s\-().]/g, "")
  return /^\d{7,15}$/.test(digitsOnly)
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()

    // Get current user
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { itineraryId, emails, phoneNumbers, itineraryTitle, senderName } = body

    // Support both separate arrays and a combined "emails" array that may contain phone numbers
    const contacts: string[] = []
    if (emails && Array.isArray(emails)) contacts.push(...emails)
    if (phoneNumbers && Array.isArray(phoneNumbers)) contacts.push(...phoneNumbers)

    if (!itineraryId || contacts.length === 0) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    // Fetch itinerary and verify the current user owns it
    const { data: itineraryRow } = await supabase
      .from("itineraries")
      .select("id, slug, title, kind, location, start_date, end_date, date_tbd, timezone, user_id")
      .eq("id", itineraryId)
      .single()

    if (!itineraryRow || itineraryRow.user_id !== user.id) {
      return NextResponse.json(
        { error: "Only the trip owner can send invitations" },
        { status: 403 }
      )
    }

    const expiresAt = computeInvitationExpiry(itineraryRow?.start_date)

    // What every invite says comes from the plan itself, not from the request:
    // the owner's name as the trip page shows it ("someone" if none, never an
    // email address), the title, dates, place and first stops (story 42).
    // The dates are calendar days and are never shifted through a time zone
    // (story 84). Every link is the plan's own shared link (story 83), so the
    // answer bar shows; none goes through /auth or carries an address.
    const [{ data: activities }, owner] = await Promise.all([
      supabase.from("activities").select("*").eq("itinerary_id", itineraryId).order("start_time", { ascending: true }),
      fetchTripOwner(supabase, itineraryId),
    ])
    const inviterName = owner ? shownName(owner) : shownName({ name: senderName })
    const inviteTrip = {
      id: itineraryRow.id,
      slug: itineraryRow.slug,
      // Story 89: an invitation carries the plan's share link.
      shareToken: await shareTokenFor(itineraryRow.id),
      title: itineraryRow.title || itineraryTitle || "",
      kind: itineraryRow.kind,
      location: itineraryRow.location,
      start_date: itineraryRow.start_date,
      end_date: itineraryRow.end_date,
      date_tbd: itineraryRow.date_tbd,
    }
    const stops = firstStopNames(itineraryRow, activities)
    const shareUrl = tripShareUrl(inviteTrip, APP_URL)

    // Use service role client for creating notifications for other users
    // This bypasses RLS so the inviter can insert notifications for the invitee.
    // It is also what finds an existing account by email or phone: those
    // columns are not readable with a session client.
    let serviceClient: ReturnType<typeof createServiceRoleClient> | null = null
    try {
      serviceClient = createServiceRoleClient()
    } catch (err) {
      console.error("Service role client unavailable — notifications may not be delivered:", err)
    }

    const results = []

    for (const contact of contacts) {
      const contactIsPhone = isPhoneNumber(contact)

      if (contactIsPhone) {
        // Phone number invitation — check if an existing user has this phone
        try {
          const formattedPhone = formatPhoneNumber(contact)

          // Look up existing user by phone number
          const { data: existingUser } = await (serviceClient || supabase)
            .from("profiles")
            .select("id, email, name, phone")
            .or(`phone.eq.${formattedPhone},phone.eq.${contact}`)
            .limit(1)
            .maybeSingle()

          if (existingUser) {
            // Existing user found — create invitation record + in-app notification + SMS
            const { error: inviteError } = await supabase.from("itinerary_invitations").insert({
              itinerary_id: itineraryId,
              inviter_id: user.id,
              invitee_id: existingUser.id,
              status: "pending",
              created_at: new Date().toISOString(),
              expires_at: expiresAt,
            })

            if (!inviteError) {
              // In-app notification — use service role client to bypass RLS
              const notifResult = await createNotification(
                {
                  userId: existingUser.id,
                  type: "invitation",
                  ...inviteAlert({ sender: senderName, title: itineraryTitle }),
                  linkUrl: `/event/${itineraryId}`,
                },
                serviceClient || supabase,
              )
              if (!notifResult.success) {
                console.error("Failed to create in-app notification for phone user:", notifResult.error)
              }

              // Also send SMS
              const inviteUrl = shareUrl
              const smsSent = await sendInvitationSMS({
                phoneNumber: formattedPhone,
                inviterName,
                itineraryTitle: inviteTrip.title,
                inviteUrl,
              })

              results.push({
                contact: formattedPhone,
                status: "invited",
                type: "user",
                smsSent,
              })
            } else {
              results.push({ contact: formattedPhone, status: "error", error: inviteError.message })
            }
          } else {
            // No existing user — store pending invitation and send SMS
            const { error: pendingError } = await supabase.from("pending_invitations").insert({
              itinerary_id: itineraryId,
              inviter_id: user.id,
              email: formattedPhone, // store phone in the email column
              status: "pending",
              created_at: new Date().toISOString(),
            })

            if (!pendingError) {
              const inviteUrl = shareUrl

              const smsSent = await sendInvitationSMS({
                phoneNumber: formattedPhone,
                inviterName,
                itineraryTitle: inviteTrip.title,
                inviteUrl,
              })

              results.push({
                contact: formattedPhone,
                status: smsSent ? "sms_sent" : "sms_failed",
                type: "phone",
              })
            } else {
              results.push({ contact: formattedPhone, status: "error", error: pendingError.message })
            }
          }
        } catch (error: any) {
          results.push({ contact, status: "error", error: error.message })
        }
      } else {
        // Email invitation
        const email = contact

        // Check if user exists with this email
        const { data: existingUser } = await (serviceClient || supabase)
          .from("profiles")
          .select("id, email, name")
          .eq("email", email)
          .single()

        if (existingUser) {
          // User exists - create invitation record + in-app notification + email
          const { error: inviteError } = await supabase.from("itinerary_invitations").insert({
            itinerary_id: itineraryId,
            inviter_id: user.id,
            invitee_id: existingUser.id,
            status: "pending",
            created_at: new Date().toISOString(),
            expires_at: expiresAt,
          })

          if (!inviteError) {
            // In-app notification — use service role client to bypass RLS
            const notifResult = await createNotification(
              {
                userId: existingUser.id,
                type: "invitation",
                ...inviteAlert({ sender: senderName, title: itineraryTitle }),
                linkUrl: `/event/${itineraryId}`,
              },
              serviceClient || supabase,
            )
            if (!notifResult.success) {
              console.error("Failed to create in-app notification for email user:", notifResult.error)
            }

            // The same invite email everyone gets (story 42).
            sendInviteEmail({ recipientEmail: email, inviterName, trip: inviteTrip, stops, userId: existingUser.id }).catch(
              (err) => console.error("Failed to send invite email to existing user:", err),
            )

            results.push({ contact: email, status: "invited", type: "user" })
          } else {
            results.push({ contact: email, status: "error", error: inviteError.message })
          }
        } else {
          // Non-user — store pending invitation and send email
          try {
            const { error: pendingError } = await supabase.from("pending_invitations").insert({
              itinerary_id: itineraryId,
              inviter_id: user.id,
              email: email,
              status: "pending",
              created_at: new Date().toISOString(),
            })

            if (!pendingError) {
              const emailResult = await sendInviteEmail({ recipientEmail: email, inviterName, trip: inviteTrip, stops })

              results.push({
                contact: email,
                status: emailResult.success ? "email_sent" : "email_failed",
                type: "non_user",
              })
            } else {
              results.push({ contact: email, status: "error", error: pendingError.message })
            }
          } catch (error: any) {
            results.push({ contact: email, status: "error", error: error.message })
          }
        }
      }
    }

    const successCount = results.filter((r) => !r.status.includes("error") && !r.status.includes("failed")).length

    return NextResponse.json({
      success: true,
      results,
      message: `Invitations sent to ${successCount} out of ${contacts.length} recipients`,
    })
  } catch (error: any) {
    console.error("Error sending invitations:", error)
    return NextResponse.json({ error: error.message || "Failed to send invitations" }, { status: 500 })
  }
}
