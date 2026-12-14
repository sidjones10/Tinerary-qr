import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { offersPassword } from "@/lib/password-offer"

/**
 * Story 102. GET: should this person be offered a password now? Asked of
 * Supabase, not read from the cookie, so the count is the current one.
 * POST { set?: boolean }: the offer was answered ("not now", or a password
 * was set). It is never shown again either way.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return NextResponse.json({ offer: offersPassword(user) }, { headers: { "cache-control": "no-store" } })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ ok: false }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { set?: unknown } | null
  const admin = adminClient()
  if (admin) {
    await admin.auth.admin
      .updateUserById(user.id, { app_metadata: { password_offered: true, ...(body?.set === true ? { password_set: true } : {}) } })
      .catch(() => null)
  }
  return NextResponse.json({ ok: true })
}
