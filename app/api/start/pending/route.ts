import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { serverFault } from "@/lib/server/log-fault"
import { PENDING_DAYS } from "@/lib/pending-confirm"

const ROUTE = "/api/start/pending"

/**
 * GET ?token=… : the plan that was waiting behind an emailed link, for the
 * person the link was sent to and nobody else. The row is kept (marked
 * claimed), so opening the link twice, or on two devices, finds it again.
 * Story 102: a plan waits 7 days; after that it is not handed out.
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
  if (!admin) return serverFault(ROUTE, "service role key is not configured", { request, userId: user.id, body: { draft: null } })
  const { data, error } = await admin.from("pending_plans").select("token, email, draft, created_at").eq("token", token).maybeSingle()
  if (error) return serverFault(ROUTE, "could not read pending_plans", { detail: error, request, userId: user.id, body: { draft: null } })
  if (!data || String(data.email).toLowerCase() !== user.email.toLowerCase()) return NextResponse.json({ draft: null }, { status: 404 })
  const made = Date.parse(String(data.created_at || ""))
  if (Number.isFinite(made) && Date.now() - made > PENDING_DAYS * 86_400_000) return NextResponse.json({ draft: null }, { status: 410 })

  await admin.from("pending_plans").update({ claimed_at: new Date().toISOString() }).eq("token", token)
  return NextResponse.json({ draft: data.draft }, { headers: { "cache-control": "no-store" } })
}
