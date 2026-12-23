import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { sendSignInLinkEmail } from "@/lib/email-notifications"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { arrivalPath, cleanEmail, MAX_PENDING_BYTES, TERMS_VERSION, type SendLinkAnswer } from "@/lib/send-link"
import { emailBlock } from "@/lib/server/email-guard"
import { serverFault, logServerFault } from "@/lib/server/log-fault"
import { SHARED_COOKIE } from "@/lib/shared-device"

const ROUTE = "/api/start/send-link"

// Ten tries per address per 15 minutes: enough for typos, not for a list of emails.
const LIMIT = { maxRequests: 10, windowSeconds: 15 * 60 }

const answer = (body: SendLinkAnswer, status = 200) => NextResponse.json(body, { status })

/** A one-time token for this address, as the emailed link and the on-the-spot sign-in both use. */
async function signInToken(admin: NonNullable<ReturnType<typeof adminClient>>, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email })
  return error ? null : (data?.properties?.hashed_token ?? null)
}

/**
 * POST { email, draft, then?, shared? } from "add people" (or "just save it", then: "open"), signed out.
 * See lib/send-link.ts for what happens to a new address and to a known one.
 *
 * Story 102: an address that already has an account never errors. The plan
 * is held in pending_plans for 7 days (and on the device), and the email asks
 * "confirm it's you to save [title]". If the server can't hold it, the link
 * still goes out and the plan comes back from the device that made it; the
 * fault is logged. Every 5xx is logged (lib/server/log-fault.ts).
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`send-link:${getClientIp(request)}`, LIMIT)
  if (!rl.allowed) return answer({ status: "error", reason: "busy" }, 429)

  const text = await request.text().catch(() => "")
  if (text.length > MAX_PENDING_BYTES) return answer({ status: "error", reason: "other" }, 413)
  let body: { email?: unknown; draft?: unknown; then?: unknown; shared?: unknown } = {}
  try {
    body = JSON.parse(text)
  } catch {
    return answer({ status: "error", reason: "other" }, 400)
  }
  const email = cleanEmail(body.email)
  if (!email) return answer({ status: "error", reason: "email" }, 400)
  const draft = body.draft && typeof body.draft === "object" ? (body.draft as Record<string, unknown>) : null
  if (!draft) return answer({ status: "error", reason: "other" }, 400)
  const shared = body.shared === true
  const title = typeof draft.title === "string" ? draft.title.trim().slice(0, 200) : ""

  // Already signed in on this device: no email; the editor saves straight to the account.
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

  // A new address gets an account. `name` is left empty on purpose: it is
  // asked for once the link is on the screen, and until then nothing made
  // from the email address is shown to friends as a name.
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

    // Signed in here and now, so the link can be shown straight away.
    const token = await signInToken(admin, email)
    const { error: signInError } = token ? await supabase.auth.verifyOtp({ type: "magiclink", token_hash: token }) : { error: new Error("no token") }
    if (signInError) return serverFault(ROUTE, "could not sign in a new account", { detail: signInError, request, userId })
    const res = answer({ status: "signed-in" })
    if (shared) res.cookies.set(SHARED_COOKIE, "1", { path: "/", sameSite: "lax", httpOnly: false })

    // And a link for later, or for another device. Not waited on, and not
    // fatal: the plan is already theirs.
    const later = await signInToken(admin, email)
    if (later) await sendSignInLinkEmail({ email, tokenHash: later, next: "/dashboard", reason: "first-plan" }).catch(() => null)
    return res
  }

  // The address has an account. Nobody is signed in on the say-so of a typed
  // address: the plan waits, and the email asks them to confirm it's them.
  const kind = draft.kind === "trip" ? "trip" : "event"
  const then = body.then === "open" ? "open" : null
  const { data: pending, error: pendingError } = await admin.from("pending_plans").insert({ email, draft }).select("token").single()
  // Not fatal: the plan is also on the device that made it, and the link
  // brings it back there. Logged so the admin errors page shows it.
  if (pendingError || !pending?.token) await logServerFault({ route: ROUTE, reason: "could not hold the plan in pending_plans", detail: pendingError ?? "no token", request })
  const token = await signInToken(admin, email)
  if (!token) return serverFault(ROUTE, "could not make a sign-in token", { request })
  const sent = await sendSignInLinkEmail({ email, tokenHash: token, next: arrivalPath(kind, pending?.token ?? null, then), reason: "confirm-save", title, shared })
  if (!sent.success) return serverFault(ROUTE, "the confirm email did not send", { detail: sent.error, request, status: 502, body: { status: "error", reason: "mail" } })
  return answer({ status: "check-email", title })
}
