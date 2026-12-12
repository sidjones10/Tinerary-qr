import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { sendSignInLinkEmail } from "@/lib/email-notifications"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { arrivalPath, cleanEmail, MAX_PENDING_BYTES, TERMS_VERSION, type SendLinkAnswer } from "@/lib/send-link"

// Ten tries per address per 15 minutes: enough for typos, not for a list of emails.
const LIMIT = { maxRequests: 10, windowSeconds: 15 * 60 }

const answer = (body: SendLinkAnswer, status = 200) => NextResponse.json(body, { status })

/** A one-time token for this address, as the emailed link and the on-the-spot sign-in both use. */
async function signInToken(admin: NonNullable<ReturnType<typeof adminClient>>, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email })
  return error ? null : (data?.properties?.hashed_token ?? null)
}

/**
 * POST { email, draft, then? } from "send the link" (or "just save it", then: "open"), signed out.
 * See lib/send-link.ts for what happens to a new address and to a known one.
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`send-link:${getClientIp(request)}`, LIMIT)
  if (!rl.allowed) return answer({ status: "error", reason: "busy" }, 429)

  const text = await request.text().catch(() => "")
  if (text.length > MAX_PENDING_BYTES) return answer({ status: "error", reason: "other" }, 413)
  let body: { email?: unknown; draft?: unknown; then?: unknown } = {}
  try {
    body = JSON.parse(text)
  } catch {
    return answer({ status: "error", reason: "other" }, 400)
  }
  const email = cleanEmail(body.email)
  if (!email) return answer({ status: "error", reason: "email" }, 400)
  const draft = body.draft && typeof body.draft === "object" ? (body.draft as Record<string, unknown>) : null
  if (!draft) return answer({ status: "error", reason: "other" }, 400)

  const admin = adminClient()
  if (!admin) return answer({ status: "error", reason: "other" }, 500)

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
    const supabase = await createClient()
    const { error: signInError } = token ? await supabase.auth.verifyOtp({ type: "magiclink", token_hash: token }) : { error: new Error("no token") }
    if (signInError) return answer({ status: "error", reason: "other" }, 500)

    // And a link for later, or for another device. Not waited on, and not
    // fatal: the plan is already theirs.
    const later = await signInToken(admin, email)
    if (later) await sendSignInLinkEmail({ email, tokenHash: later, next: "/dashboard", reason: "first-plan" }).catch(() => null)
    return answer({ status: "signed-in" })
  }

  // The address has an account. Keep the plan and email the way back to it.
  const { data: pending, error: pendingError } = await admin.from("pending_plans").insert({ email, draft }).select("token").single()
  if (pendingError || !pending?.token) return answer({ status: "error", reason: "other" }, 500)
  const token = await signInToken(admin, email)
  if (!token) return answer({ status: "error", reason: "other" }, 500)
  const kind = draft.kind === "trip" ? "trip" : "event"
  const then = (body as { then?: unknown }).then === "open" ? "open" : null
  const sent = await sendSignInLinkEmail({ email, tokenHash: token, next: arrivalPath(kind, pending.token, then), reason: then === "open" ? "finish-save-plan" : "finish-plan" })
  if (!sent.success) return answer({ status: "error", reason: "mail" }, 502)
  return answer({ status: "check-email" })
}
