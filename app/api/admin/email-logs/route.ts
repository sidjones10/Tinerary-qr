import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { maskEmailsDeep } from "@/lib/mask-email"

/**
 * Story 81: "technical details" for one logged email.
 *
 * The email log list (admin_email_logs) shows delivery status only. The
 * provider's message id, the error text and the stored payload load here, one
 * email at a time, when an admin opens "technical details". Addresses inside
 * them stay masked.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response

  const id = new URL(request.url).searchParams.get("id")
  if (!id) return NextResponse.json({ error: "which email?" }, { status: 400 })

  const { data, error } = await auth.adminClient
    .from("email_logs")
    .select("id, resend_id, error_message, metadata")
    .eq("id", id)
    .maybeSingle()

  if (error) return NextResponse.json({ error: "couldn't load the details" }, { status: 500 })
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 })

  return NextResponse.json(
    maskEmailsDeep({
      id: data.id,
      messageId: data.resend_id ?? null,
      error: data.error_message ?? null,
      payload: data.metadata ?? null,
    }),
  )
}
