import { NextResponse } from "next/server"
import crypto from "crypto"
import { adminClient } from "@/lib/server/admin-client"
import { sendPasswordReset } from "@/lib/server/password-reset"
import { revokeLinkUsable } from "@/lib/emails/account-security"
import { rateLimit, getClientIp } from "@/lib/rate-limit"

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

/**
 * Old sign-in emails linked straight here. Opening a link must change nothing,
 * because mail scanners open links on their own; send the person to the page
 * that asks first.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? ""
  const to = new URL("/auth/not-me", appUrl())
  if (token) to.searchParams.set("token", token)
  return NextResponse.redirect(to)
}

/**
 * Story 45: "that wasn't me, sign out everywhere".
 *
 * Setting a new random password through the admin API ends every session the
 * account has: Supabase auth deletes all of the user's sessions when an admin
 * changes the password (User.UpdatePassword with no session), so refresh
 * tokens stop working at once and any copy of the old password is useless.
 * Then the person is emailed a link to pick a new password.
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`revoke:${getClientIp(request)}`, { maxRequests: 10, windowSeconds: 15 * 60 })
  if (!rl.allowed) return NextResponse.json({ error: "too many tries. wait a few minutes." }, { status: 429 })

  const { token } = await request.json().catch(() => ({ token: null }))
  if (typeof token !== "string" || !token) {
    return NextResponse.json({ error: "this link is missing its code." }, { status: 400 })
  }

  const admin = adminClient()
  if (!admin) {
    console.error("revoke-sessions: SUPABASE_SERVICE_ROLE_KEY is not set")
    return NextResponse.json({ error: "something went wrong. reset your password instead." }, { status: 500 })
  }

  const { data: loginEvent } = await admin
    .from("login_events")
    .select("id, user_id, revoked, created_at")
    .eq("revoke_token", token)
    .maybeSingle()

  if (!loginEvent || !revokeLinkUsable(loginEvent.created_at)) {
    return NextResponse.json({ error: "this link is too old or isn't right. reset your password instead." }, { status: 404 })
  }
  if (loginEvent.revoked) {
    return NextResponse.json({ done: true, already: true })
  }

  const { data: userData } = await admin.auth.admin.getUserById(loginEvent.user_id)
  const userEmail = userData?.user?.email

  const randomPassword = crypto.randomBytes(32).toString("base64url")
  const { error: updateErr } = await admin.auth.admin.updateUserById(loginEvent.user_id, { password: randomPassword })
  if (updateErr) {
    console.error("revoke-sessions: password change failed, sessions not ended:", updateErr)
    return NextResponse.json({ error: "that didn't work. reset your password instead." }, { status: 500 })
  }

  await admin
    .from("login_events")
    .update({ revoked: true, revoked_at: new Date().toISOString() })
    .eq("user_id", loginEvent.user_id)
    .eq("revoked", false)

  let emailed = false
  if (userEmail) {
    emailed = (await sendPasswordReset(admin, userEmail)).sent
  }

  return NextResponse.json({ done: true, emailed })
}
