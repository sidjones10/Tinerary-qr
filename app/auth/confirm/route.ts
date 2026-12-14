import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { safeNext } from "@/lib/send-link"
import { SHARED_COOKIE } from "@/lib/shared-device"

/**
 * Where an emailed sign-in link lands: /auth/confirm?token_hash=…&next=…
 *
 * The token is checked on the server, so the link works on any device, not
 * only the one that asked for it. Opening it is also what shows the address
 * belongs to this person: an account made from a typed address is marked
 * verified here, and every other session on it is ended, in case someone
 * else typed the address first.
 *
 * A password reset link (type=recovery, story 45) signs the person in for the
 * reset and always lands on the new-password page.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const tokenHash = url.searchParams.get("token_hash")
  const next = safeNext(url.searchParams.get("next"))
  const forwardedHost = request.headers.get("x-forwarded-host")
  // Behind the host's proxy the request's own origin is internal; the forwarded one is the site's.
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https"
  const origin = process.env.NODE_ENV !== "development" && forwardedHost ? `${proto}://${forwardedHost}` : url.origin

  if (tokenHash && url.searchParams.get("type") === "recovery") {
    const supabase = await createClient()
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash })
    if (!error) return NextResponse.redirect(`${origin}/auth/reset-password`)
    return NextResponse.redirect(
      `${origin}/auth/forgot-password?message=${encodeURIComponent("that reset link has expired or was already used. ask for a new one below.")}`,
    )
  }

  if (tokenHash) {
    // Story 102: a link asked for on a shared device signs in for this browser session only.
    const shared = url.searchParams.get("shared") === "1"
    const supabase = await createClient({ shared })
    // "email", not "magiclink": for an address with no account yet,
    // generateLink({ type: "magiclink" }) makes the account and hands back a
    // sign-up token, which Supabase only finds when checked as "email" (or
    // "signup"). "email" finds both kinds.
    const { data, error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash })
    if (!error && data.session && data.user) {
      const admin = adminClient()
      if (admin) {
        const unverified = data.user.app_metadata?.email_unverified === true
        // Story 102: count emailed-link sign-ins; after the second, a password is offered once.
        const linkSignIns = Number(data.user.app_metadata?.link_sign_ins || 0) + 1
        await admin.auth.admin
          .updateUserById(data.user.id, { app_metadata: { link_sign_ins: linkSignIns, ...(unverified ? { email_unverified: false } : {}) } })
          .catch(() => null)
        if (unverified) await admin.auth.admin.signOut(data.session.access_token, "others").catch(() => null)
      }
      const res = NextResponse.redirect(`${origin}${next}`)
      if (shared) res.cookies.set(SHARED_COOKIE, "1", { path: "/", sameSite: "lax" })
      else res.cookies.delete(SHARED_COOKIE)
      return res
    }
  }
  return NextResponse.redirect(`${origin}/auth?message=${encodeURIComponent("that link has expired or was already used. enter your email to get a new one.")}`)
}
