import { NextResponse } from "next/server"
import { createClient, createServiceRoleClient } from "@/utils/supabase/server"
import { maskEmail } from "@/lib/mask-email"
import { rateLimit, getClientIp } from "@/lib/rate-limit"
import { recordAuditLog, writeAuditLog } from "@/lib/audit-log"
import {
  audienceFor,
  BULK_TEMPLATES,
  confirmationMatches,
  hasRecentTest,
  isBulkTemplate,
  loadBulkRecipients,
  MAX_BULK_RECIPIENTS,
} from "@/lib/bulk-email"
import {
  isMarketingPaused,
  isOneQuestion,
  MARKETING_PAUSED_MESSAGE,
  postalAddress,
  sendMarketingEmail,
} from "@/lib/marketing-emails"
import { unsubscribeUrl } from "@/lib/marketing-unsubscribe"
import { isNoticeTemplate, sendNoticeEmail } from "@/lib/notice-emails"

/**
 * What still stops a real send (story 47), in words for the admin page.
 * Preview, dry run and a test to yourself work either way.
 */
function sendBlockers(template: string): string[] {
  const out: string[] = []
  if (isMarketingPaused() && !isOneQuestion(template)) out.push(MARKETING_PAUSED_MESSAGE)
  if (!postalAddress()) {
    out.push(
      "no postal address yet. add MARKETING_POSTAL_ADDRESS in vercel (a po box or virtual mailbox works) before anything can send",
    )
  }
  return out
}

/**
 * The only way to email everyone (story 77). One endpoint, four steps:
 *
 *   preview  the exact subject and HTML recipients get, rendered for you
 *   test     sends that email to your own address, and nobody else
 *   dry_run  lists who would receive it (their answer, minus suppressed); sends nothing
 *   send     needs a test in the last 2 hours and the recipient count typed back,
 *            and is refused while marketing emails are paused or no postal
 *            address is set (story 47)
 *
 * Every dry run, test and send is written to the admin audit log. A send is
 * refused if its audit row cannot be written.
 */

export const maxDuration = 300

const LIMITS = {
  preview: { maxRequests: 60, windowSeconds: 60 * 60 },
  test: { maxRequests: 10, windowSeconds: 60 * 60 },
  dry_run: { maxRequests: 30, windowSeconds: 60 * 60 },
  send: { maxRequests: 3, windowSeconds: 60 * 60 },
} as const

type Action = keyof typeof LIMITS

function fail(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error, ...extra }, { status })
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return fail(401, "sign in first")

    const { data: profile } = await supabase
      .from("profiles")
      .select("is_admin, name, username")
      .eq("id", user.id)
      .single()
    if (!profile?.is_admin) return fail(403, "admins only")

    const body = await request.json().catch(() => ({}))
    const action = body?.action as Action
    const template = body?.template
    if (!Object.prototype.hasOwnProperty.call(LIMITS, action)) return fail(400, "unknown step")
    if (!isBulkTemplate(template)) {
      return fail(400, "only marketing emails and service notices can go to everyone")
    }

    const ip = getClientIp(request)
    const rl = await rateLimit(`admin-bulk-email:${action}:${user.id}`, LIMITS[action])
    if (!rl.allowed) return fail(429, "too many tries. wait a bit and try again")

    const t = BULK_TEMPLATES[template]
    const adminName = profile.name || profile.username || "there"
    const { subject, html } = t.render({
      userId: user.id,
      name: adminName,
      unsubscribeUrl: unsubscribeUrl(user.id),
      postalAddress: postalAddress(),
    })
    // Service notices (story 104) aren't marketing: no pause, no postal address rule.
    const notice = isNoticeTemplate(template)
    const blockers = notice ? [] : sendBlockers(template)
    const audience = audienceFor(template)

    if (action === "preview") {
      return NextResponse.json({ success: true, subject, html, blockers })
    }

    if (action === "test") {
      if (!user.email) return fail(400, "your account has no email to send a test to")
      const test = { email: user.email, name: adminName }
      const result = notice
        ? await sendNoticeEmail({ template, userId: user.id, test })
        : await sendMarketingEmail({ template, userId: user.id, test })
      if (!result.success) return fail(502, result.error || "the test did not send")
      await writeAuditLog({
        actor_id: user.id,
        action: "bulk_email_test",
        ip_address: ip,
        metadata: { template, subject, to: user.email },
      })
      return NextResponse.json({ success: true, sentTo: user.email })
    }

    // Paused, or no postal address: refuse before reading anyone's address.
    if (action === "send" && blockers.length > 0) {
      return fail(423, blockers[0], { blockers })
    }

    // Admins' own sessions only see masked addresses (story 81); the real
    // ones are read with the service role, after the admin check above.
    const service = createServiceRoleClient()
    const { recipients, suppressed, tooMany } = await loadBulkRecipients(service, audience)
    if (tooMany) {
      return fail(
        413,
        `more than ${MAX_BULK_RECIPIENTS} recipients. this needs a batched sender first`,
      )
    }

    if (action === "dry_run") {
      await writeAuditLog({
        actor_id: user.id,
        action: "bulk_email_dry_run",
        ip_address: ip,
        metadata: { template, subject, count: recipients.length, suppressed, audience },
      })
      return NextResponse.json({
        audience,
        success: true,
        subject,
        count: recipients.length,
        suppressed,
        blockers,
        recipients: recipients.map((r) => ({ id: r.id, email: maskEmail(r.email), name: r.name })),
      })
    }

    // action === "send"
    if (typeof body.confirmCount !== "string" || !body.confirmCount.trim()) {
      return fail(400, "type the number of recipients to confirm")
    }
    if (!confirmationMatches(body.confirmCount, recipients.length)) {
      return fail(
        409,
        `the recipient count is ${recipients.length}. run the dry run again and retype it`,
        {
          count: recipients.length,
        },
      )
    }
    if (!(await hasRecentTest(supabase, user.id, template))) {
      return fail(412, "send a test to yourself first")
    }

    // On the record before anything goes out.
    const logged = await recordAuditLog({
      actor_id: user.id,
      action: "bulk_email_send",
      ip_address: ip,
      metadata: { template, subject, count: recipients.length, suppressed },
    })
    if (!logged) return fail(503, "the audit log could not be written, so nothing was sent")

    let sent = 0
    const errors: { email: string; error: string }[] = []
    for (const r of recipients) {
      // Checks suppression (and, for marketing, consent, pause and address) again for each person.
      const result = notice
        ? await sendNoticeEmail({ template, userId: r.id, db: service })
        : await sendMarketingEmail({ template, userId: r.id, db: service })
      if (result.success) sent++
      else errors.push({ email: r.email, error: result.error || "unknown error" })
      if (recipients.length > 1) await new Promise((res) => setTimeout(res, 100))
    }

    await writeAuditLog({
      actor_id: user.id,
      action: "bulk_email_send_result",
      ip_address: ip,
      metadata: { template, subject, count: recipients.length, sent, failed: errors.length },
    })

    return NextResponse.json({
      success: true,
      stats: { total: recipients.length, sent, failed: errors.length },
      errors: errors.length ? errors : undefined,
    })
  } catch (error: unknown) {
    console.error("Bulk email error:", error)
    return fail(500, error instanceof Error ? error.message : "unknown error")
  }
}
