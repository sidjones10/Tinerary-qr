import { NextResponse } from "next/server"
import { emailBlock } from "@/lib/server/email-guard"
import { sendLinkErrorText } from "@/lib/send-link"
import { createClient } from "@/lib/supabase/server"
import { EMAIL_REGEX, cleanCity, cleanInstagramHandle } from "@/lib/beta-waitlist"

/** Postgres unique-violation: the email is already on the list. */
const UNIQUE_VIOLATION = "23505"

const SAVE_FAILED = "We couldn't save that just now. Try again in a minute."

/**
 * Beta waitlist signup (migration 137).
 *
 *   200 { ok: true }   saved, or the email was already on the list
 *   400 { error }      invalid body, email or instagram handle
 *   403 { error }      the visitor is on Tor (lib/server/email-guard.ts)
 *   500 { error }      the insert failed
 *
 * A new email and one already on the list get the same answer, so the form
 * can't be used to find out whether someone signed up.
 */
export async function POST(request: Request) {
  let body: { email?: unknown; instagram?: unknown; city?: unknown; source?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "We couldn't read that. Try again." }, { status: 400 })
  }

  const email = (typeof body?.email === "string" ? body.email : "").trim().toLowerCase()
  if (!email) {
    return NextResponse.json({ error: "Enter your email." }, { status: 400 })
  }
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    return NextResponse.json(
      { error: "That doesn't look like an email. Check it and try again." },
      { status: 400 },
    )
  }

  const block = await emailBlock(request, email)
  if (block) {
    return NextResponse.json({ error: sendLinkErrorText(block) }, { status: block === "network" ? 403 : 400 })
  }

  const instagram = cleanInstagramHandle(body.instagram)
  if (instagram === "invalid") {
    return NextResponse.json(
      {
        error:
          "That instagram handle has characters instagram doesn't allow. Leave it blank if you like.",
      },
      { status: 400 },
    )
  }

  const row = {
    email,
    instagram_handle: instagram,
    city: cleanCity(body.city),
    source: typeof body.source === "string" && body.source ? body.source.slice(0, 100) : null,
  }

  try {
    const supabase = await createClient()
    // No .select(): the table is insert only, nobody can read it back.
    const { error } = await supabase.from("beta_waitlist").insert(row)
    if (error && error.code !== UNIQUE_VIOLATION) {
      console.error("beta-waitlist insert failed:", error.code, error.message)
      return NextResponse.json({ error: SAVE_FAILED }, { status: 500 })
    }
  } catch (err) {
    console.error("beta-waitlist insert threw:", err)
    return NextResponse.json({ error: SAVE_FAILED }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
