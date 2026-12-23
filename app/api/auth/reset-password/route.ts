import { NextResponse } from "next/server"
import { adminClient } from "@/lib/server/admin-client"
import { sendPasswordReset } from "@/lib/server/password-reset"
import { emailBlock } from "@/lib/server/email-guard"
import { sendLinkErrorText } from "@/lib/send-link"
import { rateLimit, getClientIp } from "@/lib/rate-limit"

// 3 password reset requests per IP per 15 minutes
const RESET_RATE_LIMIT = { maxRequests: 3, windowSeconds: 15 * 60 }

export async function POST(request: Request) {
  try {
    // Rate limit by IP
    const ip = getClientIp(request)
    const rl = await rateLimit(`reset:${ip}`, RESET_RATE_LIMIT)
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: "Too many password reset requests. Please try again later.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)),
          },
        },
      )
    }

    const { email } = await request.json()

    if (!email) {
      return NextResponse.json(
        {
          success: false,
          message: "Email is required",
        },
        { status: 400 },
      )
    }

    // The network only: an existing account with an odd address can still reset.
    if (await emailBlock(request)) {
      return NextResponse.json({ success: false, message: sendLinkErrorText("network") }, { status: 403 })
    }

    const admin = adminClient()
    if (!admin) {
      console.error("password reset: SUPABASE_SERVICE_ROLE_KEY is not set")
      return NextResponse.json({ success: false, message: "something went wrong. try again in a minute." }, { status: 500 })
    }

    // Story 45: our own email, not Supabase's template. The answer is the same
    // whether or not the address has an account.
    await sendPasswordReset(admin, String(email).trim().toLowerCase())

    return NextResponse.json({
      success: true,
      message: "Password reset email sent",
    })
  } catch (error) {
    console.error("Password reset error:", error)
    return NextResponse.json(
      {
        success: false,
        message: "An unexpected error occurred",
      },
      { status: 500 },
    )
  }
}
