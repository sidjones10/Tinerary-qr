import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { PREVIEW_TEMPLATES, renderPreview } from "@/lib/email-preview-catalog"

/**
 * Admin-only email preview (story 48).
 *
 * Each template is rendered by the real send function (see
 * lib/email-preview-catalog.ts), so what shows here is what users get.
 * Nothing is sent and nothing is written to email_logs.
 *
 *   GET                  -> { templates: [{ id, label, subject }] }
 *   GET ?template=<id>   -> the email's html, for an iframe
 *   GET ?template=<id>&format=text -> its plain-text version, when it has one
 */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response

  const template = request.nextUrl.searchParams.get("template")

  if (!template) {
    // One at a time: each render may read a plan's link from the database.
    const templates: Array<{ id: string; label: string; subject: string }> = []
    for (const [id, t] of Object.entries(PREVIEW_TEMPLATES)) {
      templates.push({ id, label: t.label, subject: (await renderPreview(id))?.subject ?? "" })
    }
    return NextResponse.json({ templates })
  }

  const rendered = await renderPreview(template)
  if (!rendered) {
    return NextResponse.json({ error: "unknown template" }, { status: 404 })
  }

  const wantsText = request.nextUrl.searchParams.get("format") === "text"
  if (wantsText) {
    return new NextResponse(rendered.text ?? "", {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    })
  }

  return new NextResponse(rendered.html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })
}
