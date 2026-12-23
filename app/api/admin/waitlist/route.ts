import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { maskEmailsDeep } from "@/lib/mask-email"

const PAGE_SIZE = 50
/** The most rows the database hands back in one answer. */
const CHUNK = 1000

/**
 * The beta waitlist, newest first, for admins only.
 *
 * Nobody can read beta_waitlist with their own session, admins included
 * (migration 137), so this reads it with the service role after the admin
 * check. Addresses are masked; the full one comes only from
 * POST /api/admin/reveal-email { waitlistId }, which is logged.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { adminClient } = auth

  const asked = Number(new URL(request.url).searchParams.get("page"))
  const page = Number.isInteger(asked) && asked > 0 && asked <= 100_000 ? asked : 1

  try {
    const [total, invited, bySource] = await Promise.all([
      countRows(adminClient, false),
      countRows(adminClient, true),
      countSources(adminClient),
    ])
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const current = Math.min(page, totalPages)
    const from = (current - 1) * PAGE_SIZE

    const { data, error } = await adminClient
      .from("beta_waitlist")
      .select("id, email, instagram_handle, city, source, created_at, invited_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error

    return NextResponse.json(
      maskEmailsDeep({ people: data ?? [], total, invited, bySource, page: current, totalPages }),
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    console.error("Admin waitlist error:", error)
    return NextResponse.json({ error: "the waitlist could not be read" }, { status: 500 })
  }
}

type Db = Extract<Awaited<ReturnType<typeof requireAdmin>>, { ok: true }>["adminClient"]

async function countRows(db: Db, invitedOnly: boolean): Promise<number> {
  let query = db.from("beta_waitlist").select("id", { count: "exact", head: true })
  if (invitedOnly) query = query.not("invited_at", "is", null)
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

/** How many people each link brought, biggest first. */
async function countSources(db: Db): Promise<Array<{ source: string | null; count: number }>> {
  const counts = new Map<string | null, number>()
  for (let from = 0; ; from += CHUNK) {
    const { data, error } = await db
      .from("beta_waitlist")
      .select("source")
      .order("id", { ascending: true })
      .range(from, from + CHUNK - 1)
    if (error) throw error
    for (const row of data ?? []) counts.set(row.source, (counts.get(row.source) ?? 0) + 1)
    if ((data ?? []).length < CHUNK) break
  }
  return [...counts].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count)
}
