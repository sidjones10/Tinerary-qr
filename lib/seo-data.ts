import { cache } from "react"
import { createClient } from "@supabase/supabase-js"
import type { IndexCandidate } from "@/lib/seo"

const PAGE = 200
const MAX = 5000

/**
 * Every plan discover lists, as the sitemap and the place pages weigh it.
 *
 * Read through discover_cards() with the anonymous key, so the rules that
 * decide what discover shows (public, on discover, not hidden, a real title)
 * decide here too. Whether an owner is a test account and when a plan last
 * changed are read with the service key, and only those two fields.
 */
export const fetchIndexCandidates = cache(async (): Promise<IndexCandidate[]> => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return []
  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const rows: any[] = []
  for (let offset = 0; offset < MAX; offset += PAGE) {
    const { data, error } = await anon.rpc("discover_cards", { p_ids: null, p_limit: PAGE, p_offset: offset })
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  if (rows.length === 0) return []

  const ids = rows.map((row) => row.id as string)
  const authors = [...new Set(rows.map((row) => row.author_id).filter(Boolean))] as string[]
  const testAccounts = new Set<string>()
  const updated = new Map<string, string | null>()

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (serviceKey) {
    const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const [{ data: profiles }, { data: plans }] = await Promise.all([
      authors.length
        ? service.from("profiles").select("id").in("id", authors).eq("is_test_account", true)
        : Promise.resolve({ data: [] as { id: string }[] }),
      service.from("itineraries").select("id, updated_at, created_at").in("id", ids),
    ])
    for (const p of profiles ?? []) testAccounts.add(p.id)
    for (const p of plans ?? []) updated.set(p.id, p.updated_at ?? p.created_at ?? null)
  }

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug ?? null,
    title: row.title ?? "",
    location: row.location ?? null,
    kind: row.kind === "trip" ? "trip" : "event",
    stopCount: Number(row.stop_count) || 0,
    // discover_cards lists only public, unhidden plans.
    listed: true,
    testAccount: row.author_id ? testAccounts.has(row.author_id) : false,
    updatedAt: updated.get(row.id) ?? null,
    firstStops: Array.isArray(row.first_stops) ? row.first_stops : [],
    imageUrl: row.image_url ?? null,
  }))
})
