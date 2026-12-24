import { NextResponse } from "next/server"
import { emailBlock } from "@/lib/server/email-guard"
import { adminClient } from "@/lib/server/admin-client"
import { sendSignInLinkEmail } from "@/lib/email-notifications"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { cleanEmail, safeNext } from "@/lib/send-link"

const LIMIT = { maxRequests: 5, windowSeconds: 15 * 60 }

/**
 * POST { email, next? }: emails a link that signs the person in, with no
 * password. The answer is the same whether or not the address has an
 * account, so this cannot be used to find out who has one.
 */
export async function POST(request: Request) {
  const rl = await rateLimit(`sign-in-link:${getClientIp(request)}`, LIMIT)
  if (!rl.allowed) return NextResponse.json({ ok: false, reason: "busy" }, { status: 429 })

  const body = await request.json().catch(() => null)
  const email = cleanEmail(body?.email)
  if (!email) return NextResponse.json({ ok: false, reason: "email" }, { status: 400 })
  const block = await emailBlock(request, email)
  if (block) return NextResponse.json({ ok: false, reason: block }, { status: block === "network" ? 403 : 400 })

  const admin = adminClient()
  if (admin) {
    const { data } = await admin.auth.admin.generateLink({ type: "magiclink", email })
    const token = data?.properties?.hashed_token
    if (token) await sendSignInLinkEmail({ email, tokenHash: token, next: safeNext(typeof body?.next === "string" ? body.next : null), reason: "sign-in", shared: body?.shared === true }).catch(() => null)
  }
  return NextResponse.json({ ok: true })
}
