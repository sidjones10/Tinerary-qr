import { createClient } from "@/lib/supabase/client"

/**
 * Story 67: for stolen copies on discover, the original plan, so the card can
 * say "see the original". Only originals that are public and on discover are
 * named (discover_card_origins, migration 128). Before that migration reaches
 * the database, or on any error, nothing is shown.
 */
export async function fetchCardOrigins(ids: string[]): Promise<Record<string, { id: string; slug: string | null }>> {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 200)
  if (unique.length === 0) return {}
  try {
    const { data, error } = await createClient().rpc("discover_card_origins", { p_ids: unique })
    if (error || !Array.isArray(data)) return {}
    const out: Record<string, { id: string; slug: string | null }> = {}
    for (const row of data as any[]) if (row?.id && row?.original_id) out[row.id] = { id: row.original_id, slug: row.original_slug ?? null }
    return out
  } catch {
    return {}
  }
}
