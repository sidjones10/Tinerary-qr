import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth/require-admin"
import { countUserData } from "@/lib/admin-action-counts"
import { loadUserTarget } from "@/lib/admin-action-server"

/** What a reset or delete of this person would remove (story 78). Reads only. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const { id } = await params
  const user = await loadUserTarget(auth.adminClient, id)
  if (!user) return NextResponse.json({ error: "not found" }, { status: 404 })
  const counts = await countUserData(auth.adminClient, id)
  return NextResponse.json({ user, counts })
}
