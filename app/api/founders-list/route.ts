import { NextResponse } from "next/server"
import { emailBlock } from "@/lib/server/email-guard"
import { sendLinkErrorText } from "@/lib/send-link"
import { createClient } from "@/lib/supabase/server"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Postgres unique-violation: the email is already on the list. */
const UNIQUE_VIOLATION = "23505"

/**
 * Email signup for the early-access list.
 *
 * Responses the form relies on:
 *   200 { ok: true, status: "joined" }    row inserted
 *   200 { ok: true, status: "already" }   email was already on the list
 *   400 { error }                         invalid body or email
 *   403 { error }      the visitor is on Tor (lib/server/email-guard.ts)
 *   500 { error }                         the insert failed
 */
export async function POST(request: Request) {
  let body: { email?: unknown; source?: unknown; referrer?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "We couldn't read that request. Please try again." }, { status: 400 })
  }

  const email = (typeof body?.email === "string" ? body.email : "").trim().toLowerCase()
  if (!email) {
    return NextResponse.json({ error: "Enter your email address." }, { status: 400 })
  }
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    return NextResponse.json(
      { error: "That doesn't look like an email address. Check it and try again." },
      { status: 400 },
    )
  }

  const block = await emailBlock(request, email)
  if (block) {
    return NextResponse.json({ error: sendLinkErrorText(block) }, { status: block === "network" ? 403 : 400 })
  }

  const source = typeof body.source === "string" ? body.source.slice(0, 100) : null
  const referrer = typeof body.referrer === "string" && body.referrer ? body.referrer.slice(0, 500) : null

  try {
    const supabase = await createClient()
    const { error } = await supabase.from("founders_list").insert({ email, source, referrer })

    if (error?.code === UNIQUE_VIOLATION) {
      return NextResponse.json({ ok: true, status: "already" })
    }
    if (error) {
      console.error("founders-list insert failed:", error.code, error.message)
      return NextResponse.json(
        { error: "We couldn't save your email just now. Please try again in a minute." },
        { status: 500 },
      )
    }
  } catch (err) {
    console.error("founders-list insert threw:", err)
    return NextResponse.json(
      { error: "We couldn't save your email just now. Please try again in a minute." },
      { status: 500 },
    )
  }

  return NextResponse.json({ ok: true, status: "joined" })
}
