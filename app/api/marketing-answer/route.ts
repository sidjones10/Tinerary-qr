import { NextResponse } from "next/server"
import { createServiceRoleClient } from "@/utils/supabase/server"
import { isMarketingAnswer, saveMarketingAnswer, verifyAnswerToken } from "@/lib/marketing-unsubscribe"

/**
 * Saves the answer from the one-question email (story 115). No sign-in: the
 * signed token from the email is the proof, and it only works for its owner.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!verifyAnswerToken(body?.userId, body?.token) || !isMarketingAnswer(body?.answer)) {
    return NextResponse.json({ success: false }, { status: 400 })
  }
  const ok = await saveMarketingAnswer(createServiceRoleClient(), body.userId, body.answer)
  return NextResponse.json({ success: ok }, { status: ok ? 200 : 500 })
}
