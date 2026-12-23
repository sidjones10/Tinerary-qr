import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { sendSignInLinkEmail } from "@/lib/email-notifications"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { cleanEmail, TERMS_VERSION, type SendLinkAnswer } from "@/lib/send-link"
import { continueAction, continueNext } from "@/lib/save-steal"
import { emailBlock } from "@/lib/server/email-guard"
import { serverFault } from "@/lib/server/log-fault"
import { SHARED_COOKIE } from "@/lib/shared-device"

const ROUTE = "/api/auth/continue"

// Same allowance as "send the link": enough for typos, not for a list of emails.
const LIMIT = { maxRequests: 10, windowSeconds: 15 * 60 }

const answer = (body: SendLinkAnswer, status = 200) => NextResponse.json(body, { status })

/** A one-time token for this address, as the emailed link and the on-the-spot sign-in both use. */
async function signInToken(admin: NonNullable<ReturnType<typeof adminClient>>, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email })
  return error ? null : (data?.properties?.hashed_token ?? null)
}

/**
 * Story 94. POST { email, next } from "save" or "steal", signed out.
 * `next` is the save or steal page that asked (lib/save-steal.ts).
 *
 *   a new address       an account is made and this browser is signed in to
 *                       it there and then; the page reloads and does the
 *                       save or steal. A link for later goes to the address.
 *   an address with an  nobody is signed in on the say-so of a typed address.
 *   account already     The emailed link signs them in and lands on `next`,
 *                       which does the save or steal.
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`continue:${getClientIp(request)}`, LIMIT)
  if (!rl.allowed) return answer({ status: "error", reason: "busy" }, 429)

  const body = (await request.json().catch(() => null)) as { email?: unknown; next?: unknown; shared?: unknown } | null
  const email = cleanEmail(body?.email)
  if (!email) return answer({ status: "error", reason: "email" }, 400)
  const next = continueNext(body?.next)
  if (!next) return answer({ status: "error", reason: "other" }, 400)
  const action = continueAction(next)
  const shared = body?.shared === true

  // Already signed in on this device: no email, the page does it straight away.
  const supabase = await createClient({ shared })
  const {
    data: { user: current },
  } = await supabase.auth.getUser()
  if (current) return answer({ status: "signed-in" })

  // Before any account is made or any email is sent.
  const block = await emailBlock(request, email)
  if (block) return answer({ status: "error", reason: block }, block === "network" ? 403 : 400)

  const admin = adminClient()
  if (!admin) return serverFault(ROUTE, "service role key is not configured", { request })

  // A new address gets an account, the same one-field account "add people" makes.
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { name: "", tos_accepted: true, privacy_accepted: true, signup: "send-link" },
    // Ours to clear, when a link sent to the address is opened.
    app_metadata: { email_unverified: true },
  })

  if (created?.user && !createError) {
    const userId = created.user.id
    const now = new Date().toISOString()
    // Continuing is agreeing; the screen says so next to the button.
    await admin
      .from("profiles")
      .update({ tos_accepted_at: now, tos_version: TERMS_VERSION, privacy_policy_accepted_at: now, privacy_policy_version: TERMS_VERSION, data_processing_consent: true })
      .eq("id", userId)
    await admin.from("consent_records").insert([
      { user_id: userId, consent_type: "tos", consent_version: TERMS_VERSION, consent_given: true },
      { user_id: userId, consent_type: "privacy_policy", consent_version: TERMS_VERSION, consent_given: true },
      { user_id: userId, consent_type: "data_processing", consent_version: TERMS_VERSION, consent_given: true },
    ])

    const token = await signInToken(admin, email)
    const { error: signInError } = token ? await supabase.auth.verifyOtp({ type: "magiclink", token_hash: token }) : { error: new Error("no token") }
    if (signInError) return serverFault(ROUTE, "could not sign in a new account", { detail: signInError, request, userId })
    const res = answer({ status: "signed-in" })
    if (shared) res.cookies.set(SHARED_COOKIE, "1", { path: "/", sameSite: "lax", httpOnly: false })

    // A way back in later, or on another device. Not waited on, and not fatal.
    const later = await signInToken(admin, email)
    if (later) await sendSignInLinkEmail({ email, tokenHash: later, next: "/dashboard", reason: "sign-in" }).catch(() => null)
    return res
  }

  // The address has an account. Story 102: the email asks them to confirm
  // it's them; the save or steal page finishes the job once they tap. Nothing
  // is attached before that tap.
  const title = await planTitle(admin, next)
  const token = await signInToken(admin, email)
  if (!token) return serverFault(ROUTE, "could not make a sign-in token", { request })
  const sent = await sendSignInLinkEmail({ email, tokenHash: token, next, reason: action === "save" ? "confirm-save" : "confirm-steal", title, shared })
  if (!sent.success) return serverFault(ROUTE, "the confirm email did not send", { detail: sent.error, request, status: 502, body: { status: "error", reason: "mail" } })
  return answer({ status: "check-email", title })
}

/** The title of the plan a save or steal page is for, as its page shows it to anyone with the link. */
async function planTitle(admin: NonNullable<ReturnType<typeof adminClient>>, next: string): Promise<string> {
  const id = new URL(next, "https://tinerary.invalid").pathname.split("/")[2]
  const { data } = await admin.from("itineraries").select("title, is_public").eq("id", id).maybeSingle()
  return data && data.is_public !== false && typeof data.title === "string" ? data.title.trim().slice(0, 200) : ""
}
