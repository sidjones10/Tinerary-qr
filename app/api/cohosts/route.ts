import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import type { CohostEmailProblem } from "@/lib/cohosts"
import { shownName } from "@/lib/display-name"
import { sendCohostEmail } from "@/lib/email-notifications"
import { shareTokenFor } from "@/lib/email/links"
import { rateLimit } from "@/lib/rate-limit"
import { cleanEmail } from "@/lib/send-link"
import { emailBlock } from "@/lib/server/email-guard"
import { fetchTripOwner } from "@/lib/trip-owner"

// Each one is an email to someone who may not know the sender.
const LIMIT = { maxRequests: 10, windowSeconds: 60 * 60 }

const refuse = (problem: CohostEmailProblem, status: number) => NextResponse.json({ ok: false, problem }, { status })

/**
 * Story 118. POST { planId, email }: the plan's owner makes someone a co-host
 * by address. It takes effect when they sign in with it. The answer and the
 * email are the same whether or not the address has an account, so this can't
 * be used to find out who has one.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return refuse("other", 401)

  const body = (await request.json().catch(() => null)) as { planId?: unknown; email?: unknown } | null
  const email = cleanEmail(body?.email)
  if (!email) return refuse("email", 400)
  if (typeof body?.planId !== "string") return refuse("other", 400)

  const rl = await rateLimit(`cohost:${user.id}`, LIMIT)
  if (!rl.allowed) return refuse("busy", 429)
  const block = await emailBlock(request, email)
  if (block) return refuse(block, block === "network" ? 403 : 400)

  const { data: plan } = await supabase.from("itineraries").select("id, slug, title, user_id").eq("id", body.planId).maybeSingle()
  if (!plan || plan.user_id !== user.id) return refuse("other", 403)

  // The database checks again that this is the owner's to give.
  const { error } = await supabase.rpc("cohost_invite", { p_itinerary_id: plan.id, p_email: email })
  if (error) {
    const hint = error.hint
    return refuse(hint === "email" || hint === "own" || hint === "full" ? hint : "other", 400)
  }

  const owner = await fetchTripOwner(supabase, plan.id)
  const sent = await sendCohostEmail({
    recipientEmail: email,
    ownerName: owner ? shownName(owner) : null,
    trip: { id: plan.id, slug: plan.slug, title: plan.title || "", shareToken: await shareTokenFor(plan.id) },
  })
  return NextResponse.json({ ok: true, sent: sent.success })
}
