import { notFound, redirect } from "next/navigation"
import type { NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { parseShortLink } from "@/lib/print-link"

/**
 * /i/[id] is the short link printed on pocket cards. It resolves the first
 * eight characters of a trip's id (or a full id) and sends the visitor to the
 * canonical /event/[id] page.
 *
 * The lookup runs as the visitor, so row-level security decides what a short
 * id can resolve to: anyone for a public trip, people with access otherwise.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const target = parseShortLink(id)
  if (!target) notFound()

  if (target.kind === "id") redirect(`/event/${target.id}`)

  const supabase = await createClient()
  const { data } = await supabase
    .from("itineraries")
    .select("id")
    .gte("id", target.from)
    .lte("id", target.to)
    .limit(2)

  // Two trips sharing a short id is vanishingly unlikely; if it happens,
  // refuse to guess rather than open the wrong trip.
  if (!data || data.length !== 1) notFound()

  redirect(`/event/${data[0].id}`)
}
