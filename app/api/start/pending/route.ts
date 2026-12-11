import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"

/**
 * GET ?token=… : the plan that was waiting behind an emailed link, for the
 * person the link was sent to and nobody else. The row is kept (marked
 * claimed), so opening the link twice, or on two devices, finds it again.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || ""
  if (!/^[0-9a-f]{32}$/.test(token)) return NextResponse.json({ draft: null }, { status: 404 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user?.email) return NextResponse.json({ draft: null }, { status: 401 })

  const admin = adminClient()
  if (!admin) return NextResponse.json({ draft: null }, { status: 500 })
  const { data } = await admin.from("pending_plans").select("token, email, draft").eq("token", token).maybeSingle()
  if (!data || String(data.email).toLowerCase() !== user.email.toLowerCase()) return NextResponse.json({ draft: null }, { status: 404 })

  await admin.from("pending_plans").update({ claimed_at: new Date().toISOString() }).eq("token", token)
  return NextResponse.json({ draft: data.draft }, { headers: { "cache-control": "no-store" } })
}
