import { NextResponse } from "next/server"
import { adminClient } from "@/lib/server/admin-client"

/**
 * Story 102: every 5xx from the start, save and steal endpoints is written to
 * error_logs with its reason, so it shows on the admin errors page
 * (/admin/errors). Round 5 found the send-link route failing 7 of 7 times
 * with nothing recorded anywhere.
 *
 * Logging never throws and never holds up the answer for long.
 */
export async function logServerFault(params: { route: string; reason: string; detail?: unknown; userId?: string | null; request?: Request }): Promise<void> {
  const detail = params.detail instanceof Error ? params.detail.message : params.detail
  console.error(`[${params.route}] ${params.reason}`, detail ?? "")
  const admin = adminClient()
  if (!admin) return
  try {
    await admin.from("error_logs").insert({
      error_type: "api",
      error_message: params.reason,
      component: params.route,
      url: params.request ? new URL(params.request.url).pathname : params.route,
      user_id: params.userId ?? null,
      user_agent: params.request?.headers.get("user-agent") ?? null,
      // Never the email address or the plan: just what broke.
      metadata: detail == null ? {} : { detail: typeof detail === "string" ? detail.slice(0, 500) : JSON.stringify(detail).slice(0, 500) },
    })
  } catch {
    // The log is best effort.
  }
}

/**
 * Log a server fault and answer with it. `reason` is for the admin page;
 * the person sees "that's on us, not you" (lib/send-link.ts).
 */
export async function serverFault(
  route: string,
  reason: string,
  options: { detail?: unknown; request?: Request; userId?: string | null; status?: number; body?: Record<string, unknown> } = {},
) {
  await logServerFault({ route, reason, detail: options.detail, request: options.request, userId: options.userId })
  return NextResponse.json(options.body ?? { status: "error", reason: "server" }, { status: options.status ?? 500 })
}
