import { NextResponse } from "next/server"
import { adminClient } from "@/lib/server/admin-client"
import { requireCron } from "@/lib/auth/require-cron"
import { sendActivityDigests } from "@/lib/server/activity-digest"

/**
 * Story 44: the evening digest. Vercel runs this once a day (vercel.json).
 * Each plan that had answers or comments since its last digest gets one
 * email to its owner; a plan with none gets nothing. Running it twice in a
 * day sends nothing more.
 */
export async function GET(request: Request) {
  const unauthorized = requireCron(request)
  if (unauthorized) return unauthorized

  const admin = adminClient()
  if (!admin) return NextResponse.json({ error: "server key not configured" }, { status: 500 })

  try {
    const result = await sendActivityDigests(admin)
    return NextResponse.json({ success: true, ...result })
  } catch (error: any) {
    console.error("Activity digest failed:", error)
    return NextResponse.json({ error: error?.message || "digest failed" }, { status: 500 })
  }
}
