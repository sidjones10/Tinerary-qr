import { NextResponse } from "next/server"
import { createServiceRoleClient } from "@/utils/supabase/server"
import { unsubscribeFromMarketing, verifyUnsubscribeToken } from "@/lib/marketing-unsubscribe"

/**
 * One-click unsubscribe (RFC 8058). Mail clients POST here from the
 * List-Unsubscribe header on every marketing email (story 47). No sign-in:
 * the signed token in the link is the proof.
 */
export async function POST(request: Request) {
  const url = new URL(request.url)
  const userId = url.searchParams.get("u")
  const token = url.searchParams.get("t")
  if (!verifyUnsubscribeToken(userId, token)) {
    return NextResponse.json({ success: false, error: "this unsubscribe link doesn't work" }, { status: 400 })
  }
  const ok = await unsubscribeFromMarketing(createServiceRoleClient(), userId!)
  if (!ok) return NextResponse.json({ success: false, error: "try again in a minute" }, { status: 500 })
  return NextResponse.json({ success: true })
}

/** Someone opened the header link in a browser: show the page, which unsubscribes. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  return NextResponse.redirect(new URL(`/unsubscribe${url.search}`, url.origin), 303)
}
