import { NextResponse } from "next/server"
import { Resend } from "resend"
import { requireAdmin } from "@/lib/auth/require-admin"
import { logAdminAction } from "@/lib/admin-audit"
import { deployEnvironment } from "@/lib/deploy-environment"
import { renderPreview } from "@/lib/email-preview-catalog"
import { escapeHtml } from "@/lib/sanitize"
import { SUPPRESSED_ERROR, suppressedAmong } from "@/lib/email-suppression"

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

/**
 * Admin-only test email (story 48).
 *
 * A test goes to one address only: the signed-in admin's own. The request
 * may not name any other address (email, to, cc or bcc); if it does, nothing
 * is sent. Every test is written to the audit log.
 *
 * Body: { type?: "diagnostics" | "reminder", template?: <email-preview id> }
 *   - diagnostics (default): checks Resend is set up, with an environment line
 *   - reminder: the day-before reminder with sample data
 *   - template: any template from the email preview, subject marked "[test]"
 */

/** Old type names still accepted. */
const TYPE_TO_TEMPLATE: Record<string, string> = { reminder: "countdownReminder" }

function addressesIn(body: Record<string, unknown>): string[] {
  const out: string[] = []
  for (const key of ["email", "to", "cc", "bcc", "recipients"]) {
    const v = body[key]
    if (v == null || v === "") continue
    if (Array.isArray(v)) out.push(...v.map((x) => String(x)))
    else out.push(String(v))
  }
  return out
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function diagnosticsEmail(params: { fromEmail: string; useTestDomain: boolean }) {
  const environment = deployEnvironment()
  return {
    subject: "[test] email is working",
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;background:#ffffff;">
  <div style="max-width:560px;margin:0 auto;">
    <p style="margin:0 0 8px;font-size:13px;letter-spacing:1px;color:#6b7280;">test email · only sent to you</p>
    <h1 style="margin:0 0 16px;font-size:24px;">email is working</h1>
    <p style="margin:0 0 16px;">this test was sent from tinerary's admin area to your own address.</p>
    <div style="background:#1f2937;color:#d1fae5;padding:16px;border-radius:8px;font-family:ui-monospace,Menlo,monospace;font-size:13px;line-height:1.6;">
      environment: ${escapeHtml(environment)}<br>
      app url: ${escapeHtml(APP_URL)}<br>
      from: ${escapeHtml(params.fromEmail)}<br>
      using test domain: ${params.useTestDomain ? "yes" : "no"}<br>
      sent at: ${new Date().toISOString()}
    </div>
  </div>
</body>
</html>`,
    text: [
      "email is working",
      "",
      "this test was sent from tinerary's admin area to your own address.",
      "",
      `environment: ${environment}`,
      `app url: ${APP_URL}`,
      `from: ${params.fromEmail}`,
      `using test domain: ${params.useTestDomain ? "yes" : "no"}`,
    ].join("\n"),
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response

  const ownAddress = auth.user.email
  if (!ownAddress) {
    return NextResponse.json({ success: false, error: "your account has no email address to send a test to" }, { status: 400 })
  }

  const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>

  if (addressesIn(body).some((a) => !same(a, ownAddress))) {
    return NextResponse.json(
      { success: false, error: "test emails only go to your own address" },
      { status: 403 },
    )
  }

  const type = typeof body.type === "string" ? body.type : "diagnostics"
  const templateId =
    typeof body.template === "string" ? body.template : TYPE_TO_TEMPLATE[type] ?? (type === "diagnostics" || type === "welcome" ? null : type)

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { success: false, error: "RESEND_API_KEY is not set", environment: deployEnvironment() },
      { status: 500 },
    )
  }

  const useTestDomain = process.env.NODE_ENV === "development" || process.env.USE_RESEND_TEST_DOMAIN === "true"
  const fromEmail = useTestDomain ? "Tinerary Test <onboarding@resend.dev>" : "Tinerary <noreply@tinerary.com>"

  let content: { subject: string; html: string; text?: string }
  if (templateId) {
    const rendered = await renderPreview(templateId)
    if (!rendered) {
      return NextResponse.json({ success: false, error: "unknown template" }, { status: 400 })
    }
    content = { subject: `[test] ${rendered.subject}`, html: rendered.html, text: rendered.text }
  } else {
    content = diagnosticsEmail({ fromEmail, useTestDomain })
  }

  try {
    // Story 50: the suppression list applies to test sends too.
    const blocked = await suppressedAmong(auth.adminClient, [ownAddress])
    if (blocked.size > 0) {
      return NextResponse.json({ success: false, error: SUPPRESSED_ERROR }, { status: 409 })
    }

    const resend = new Resend(process.env.RESEND_API_KEY)
    const result = await resend.emails.send({
      from: fromEmail,
      to: ownAddress,
      subject: content.subject,
      html: content.html,
      ...(content.text ? { text: content.text } : {}),
    })
    if (result.error) throw new Error(result.error.message)

    await logAdminAction({
      actorId: auth.user.id,
      action: "test_email_sent",
      target: { type: "email", label: templateId ?? "diagnostics" },
      details: { template: templateId ?? "diagnostics", subject: content.subject, environment: deployEnvironment() },
      request,
    })

    return NextResponse.json({
      success: true,
      message: "test sent to your own address",
      emailId: result.data?.id,
      environment: deployEnvironment(),
    })
  } catch (error: any) {
    console.error("Test email error:", error)
    return NextResponse.json({ success: false, error: error?.message ?? "send failed" }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({
    message: "admin test email",
    usage: "POST { type?: 'diagnostics' | 'reminder', template?: string } (admins only)",
    note: "a test only ever goes to your own address",
  })
}
