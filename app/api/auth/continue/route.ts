import { NextResponse } from "next/server"
import { createClient } from "@/utils/supabase/server"
import { adminClient } from "@/lib/server/admin-client"
import { sendSignInLinkEmail } from "@/lib/email-notifications"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { ageOn, MIN_AGE, parseBirthDate } from "@/lib/age"
import { cleanEmail, TERMS_VERSION, type SendLinkAnswer } from "@/lib/send-link"
import { continueAction, continueNext } from "@/lib/save-steal"
import { emailBlock } from "@/lib/server/email-guard"
import { serverFault } from "@/lib/server/log-fault"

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
 * Story 94. POST { email, birthDate, next } from "save" or "steal", signed out.
 * `next` is the save or steal page that asked (lib/save-steal.ts).
 *
 *   under 18            refused before an account, an email or a record exists.
 *   any address         nobody is signed in on the say-so of a typed address.
 *                       A new address gets its account made first. The
 *                       emailed link signs them in and lands on `next`,
 *                       which does the save or steal.
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`continue:${getClientIp(request)}`, LIMIT)
  if (!rl.allowed) return answer({ status: "error", reason: "busy" }, 429)

  const body = (await request.json().catch(() => null)) as { email?: unknown; next?: unknown; birthDate?: unknown; shared?: unknown } | null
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

  // The answer is the same whether or not the address has an account, so the
  // screen never tells. Nothing is kept from someone who is refused.
  const birthDate = parseBirthDate(body?.birthDate)
  if (!birthDate) return answer({ status: "error", reason: "birth" }, 400)
  if (ageOn(birthDate) < MIN_AGE) return answer({ status: "error", reason: "age" }, 403)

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
      .update({ tos_accepted_at: now, tos_version: TERMS_VERSION, privacy_policy_accepted_at: now, privacy_policy_version: TERMS_VERSION, data_processing_consent: true, date_of_birth: birthDate, account_type: "standard" })
      .eq("id", userId)
    await admin.from("consent_records").insert([
      { user_id: userId, consent_type: "tos", consent_version: TERMS_VERSION, consent_given: true },
      { user_id: userId, consent_type: "privacy_policy", consent_version: TERMS_VERSION, consent_given: true },
      { user_id: userId, consent_type: "data_processing", consent_version: TERMS_VERSION, consent_given: true },
    ])

    // Story 94 fix: nobody is signed in on the say-so of a typed address,
    // new or not. The new account waits for its owner to open the link,
    // exactly like an address that already had one.
  }

  // An address that already had an account keeps what is on file: the person
  // typing has not shown it is theirs.

  if (action === "steal") {
    // Counted once the screen is finished; the admin page compares it with taps.
    await admin.from("growth_events").insert({ event_type: "steal_finished", itinerary_id: next.split(/[/?]/)[2] })
  }

  // Every address ends here, new or not. Story 102: the email asks them to confirm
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
