import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { recordAuditLog } from "@/lib/audit-log"
import { getClientIp, rateLimit } from "@/lib/rate-limit"

/**
 * Story 81: the only way an admin sees a full email address.
 *
 * POST { userId } reveals a person's address; POST { emailLogId } reveals the
 * recipient of one logged email; POST { waitlistId } reveals one person on the
 * beta waitlist. The reveal is written to the audit log first;
 * if that write fails, the address is not returned.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { adminClient, user } = auth

  const body = await request.json().catch(() => ({}))
  const userId = typeof body?.userId === "string" ? body.userId : null
  const emailLogId = typeof body?.emailLogId === "string" ? body.emailLogId : null
  const waitlistId = typeof body?.waitlistId === "string" ? body.waitlistId : null
  if ([userId, emailLogId, waitlistId].filter(Boolean).length !== 1) {
    return NextResponse.json({ error: "say whose email to reveal" }, { status: 400 })
  }

  const rl = await rateLimit(`admin-reveal-email:${user.id}`, { maxRequests: 60, windowSeconds: 60 * 60 })
  if (!rl.allowed) {
    return NextResponse.json({ error: "too many reveals. wait a bit and try again" }, { status: 429 })
  }

  let email: string | null = null
  let label = ""
  let targetId = ""
  let targetType: "user" | "email_log" | "waitlist"

  if (userId) {
    targetType = "user"
    targetId = userId
    const { data } = await adminClient
      .from("profiles")
      .select("email, username, name")
      .eq("id", userId)
      .maybeSingle()
    email = data?.email ?? null
    label = data?.username ? `@${data.username}` : data?.name || "someone"
  } else if (waitlistId) {
    targetType = "waitlist"
    targetId = waitlistId
    const { data } = await adminClient.from("beta_waitlist").select("email").eq("id", waitlistId).maybeSingle()
    email = data?.email ?? null
    label = "someone on the beta waitlist"
  } else {
    targetType = "email_log"
    targetId = emailLogId!
    const { data } = await adminClient
      .from("email_logs")
      .select("recipient_email, email_type, subject")
      .eq("id", emailLogId)
      .maybeSingle()
    email = data?.recipient_email ?? null
    label = data ? `${data.email_type || "email"}: ${data.subject || ""}`.trim() : ""
  }

  if (!email) return NextResponse.json({ error: "no email on file" }, { status: 404 })

  const logged = await recordAuditLog({
    actor_id: user.id,
    action: "email_revealed",
    target_id: targetId,
    metadata: { target_type: targetType, target_label: label },
    ip_address: getClientIp(request),
  })
  if (!logged) {
    return NextResponse.json(
      { error: "couldn't write this to the audit log, so the email stays hidden" },
      { status: 503 },
    )
  }

  return NextResponse.json({ email })
}
