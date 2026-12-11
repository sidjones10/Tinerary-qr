import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { bounceReason } from "@/lib/admin-metrics"
import { maskEmailsDeep } from "@/lib/mask-email"

/**
 * Story 80: why each bounce happened, in plain words. The provider payload
 * stays on the server (admins can't read email_logs since story 81); only
 * the log id and the plain reason leave this route. Addresses come masked
 * from admin_email_logs on the page.
 */
export async function GET() {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { adminClient } = auth

  const { data, error } = await adminClient
    .from("email_logs")
    .select("id, error_message, bounced_at, status")
    .or("bounced_at.not.is.null,status.eq.bounced")
    .order("created_at", { ascending: false })
    .limit(1000)

  if (error) return NextResponse.json({ error: "couldn't load bounces" }, { status: 500 })
  return NextResponse.json(
    maskEmailsDeep({
      reasons: (data ?? []).map((row) => ({ id: row.id as string, reason: bounceReason(row.error_message as string | null) })),
    }),
  )
}
