import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { commentAlert } from "@/lib/alerts"
import { emailPrefs, replyRecipient } from "@/lib/activity-digest"
import { sendCommentReplyEmail } from "@/lib/activity-emails"
import { isSuppressedAddress } from "@/lib/server/activity-digest"
import { APP_URL } from "@/lib/email-notifications"
import { tripUrl } from "@/lib/trip-link"

// A comment is told about only while it is new; an old id can't be replayed.
const FRESH_MS = 10 * 60 * 1000
// How far up a chain of replies to look for the comment that started it.
const MAX_DEPTH = 20

/**
 * Called after someone posts a comment (story 44).
 *
 *   * The plan's owner gets an in-app alert. Their email waits for the
 *     evening digest (/api/cron/activity-digest).
 *   * When the comment replies to someone else's comment, that person may be
 *     emailed at once, at most once an hour per thread.
 *
 * Likes and follows send no email any more. The route reads the comment
 * itself, so a caller can't make it say anything that wasn't posted.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const { type, commentId } = body as { type?: string; commentId?: string }

    if (type === "like" || type === "follow") {
      return NextResponse.json({ success: true, skipped: true, reason: "no email for likes or follows" })
    }
    if (type !== "comment" || typeof commentId !== "string") {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const admin = adminClient()
    if (!admin) {
      console.error("SUPABASE_SERVICE_ROLE_KEY is not set")
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 })
    }

    const { data: comment } = await admin
      .from("comments")
      .select("id, itinerary_id, user_id, parent_comment_id, content, created_at, hidden_at")
      .eq("id", commentId)
      .maybeSingle()

    if (!comment || comment.user_id !== user.id || comment.hidden_at) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    if (Date.now() - new Date(comment.created_at).getTime() > FRESH_MS) {
      return NextResponse.json({ success: true, skipped: true, reason: "not new" })
    }

    const [{ data: plan }, { data: commenter }] = await Promise.all([
      admin.from("itineraries").select("id, user_id, title, slug").eq("id", comment.itinerary_id).maybeSingle(),
      admin.from("profiles").select("name, avatar_url").eq("id", user.id).maybeSingle(),
    ])
    if (!plan) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const commenterName = commenter?.name?.trim() || "someone"
    const title = plan.title?.trim() || "your plan"
    const url = tripUrl({ id: plan.id, slug: plan.slug }, APP_URL)

    // 1. In-app alert for the owner. No email: that waits for the digest.
    if (plan.user_id && plan.user_id !== user.id) {
      const { data: ownerPrefs } = await admin
        .from("user_preferences")
        .select("notification_preferences")
        .eq("user_id", plan.user_id)
        .maybeSingle()
      const inApp = (ownerPrefs?.notification_preferences as Record<string, unknown> | null)?.likesComments !== false
      if (inApp) {
        await admin.from("notifications").insert({
          user_id: plan.user_id,
          type: "new_comment",
          ...commentAlert({ name: commenterName, title, preview: comment.content || "" }),
          link_url: url.replace(APP_URL, ""),
          image_url: commenter?.avatar_url || null,
          metadata: { itineraryTitle: plan.title },
          is_read: false,
        })
      }
    }

    // 2. A direct reply: email the person replied to, at most once an hour per thread.
    let replied: "sent" | "skipped" | "none" = "none"
    if (comment.parent_comment_id) {
      const { data: parent } = await admin
        .from("comments")
        .select("id, user_id, parent_comment_id")
        .eq("id", comment.parent_comment_id)
        .maybeSingle()

      const recipientId = parent
        ? replyRecipient({ userId: user.id, parentAuthorId: parent.user_id })
        : null

      if (parent && recipientId) {
        replied = "skipped"
        // The thread is the top-level comment the chain started from.
        let threadId: string = parent.id
        let up: string | null = parent.parent_comment_id
        for (let depth = 0; up && depth < MAX_DEPTH; depth++) {
          threadId = up
          const { data: next } = await admin.from("comments").select("parent_comment_id").eq("id", up).maybeSingle()
          up = next?.parent_comment_id ?? null
        }

        const [{ data: recipient }, { data: prefsRow }] = await Promise.all([
          admin.from("profiles").select("email, name").eq("id", recipientId).maybeSingle(),
          admin.from("user_preferences").select("notification_preferences").eq("user_id", recipientId).maybeSingle(),
        ])
        const prefs = emailPrefs(prefsRow?.notification_preferences as Record<string, unknown> | null)

        if (recipient?.email && prefs.commentReplies && !(await isSuppressedAddress(admin, recipient.email))) {
          const { data: claimed } = await admin.rpc("claim_comment_reply_email", {
            p_thread_id: threadId,
            p_recipient_id: recipientId,
            p_comment_id: comment.id,
          })
          if (claimed === true) {
            const sent = await sendCommentReplyEmail({
              to: recipient.email,
              userId: recipientId,
              itineraryId: plan.id,
              commentId: comment.id,
              name: recipient.name,
              replierName: commenterName,
              title,
              reply: comment.content || "",
              url,
            })
            if (sent.success) replied = "sent"
          }
        }
      }
    }

    return NextResponse.json({ success: true, reply: replied })
  } catch (error: any) {
    console.error("Error in comment notification:", error)
    return NextResponse.json({ error: "Failed to notify" }, { status: 500 })
  }
}
