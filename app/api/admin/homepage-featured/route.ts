import { NextResponse } from "next/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import { requireAdmin } from "@/lib/auth/require-admin"
import { logAdminAction, readJson } from "@/lib/admin-action-server"
import { getClientIp } from "@/lib/rate-limit"
import { planRefFromInput } from "@/lib/homepage"

/**
 * Story 98: the admin setting "featured on homepage". Up to three plans, in
 * order. Every plan must pass homepage_feature_problems() (migration 133):
 * public and on discover, upcoming or undated, a place, 3+ stops and a cover
 * photo. Admin accounts only; every change goes to the audit log.
 *
 * GET               the list as saved, each with what (if anything) keeps it off the homepage
 * GET ?plan=<link>  look a plan up by its id or link, before adding it
 * PUT { plans }     save the list: [{ id, card_url, card_url_2x, card_source, card_width, card_height }]
 */

type Client = SupabaseClient<any, any, any>

const MIGRATION_MISSING = "the homepage list isn't set up yet. migration 133 needs to be applied."

async function problemsFor(db: Client, id: string): Promise<string[] | null> {
  const { data, error } = await db.rpc("homepage_feature_problems", { p_itinerary_id: id })
  if (error) return null
  return Array.isArray(data) ? (data as string[]) : []
}

async function coverOf(db: Client, id: string): Promise<string | null> {
  const { data } = await db
    .from("itinerary_cover_media")
    .select("url")
    .eq("itinerary_id", id)
    .eq("kind", "photo")
    .eq("under_review", false)
    .order("position", { ascending: true })
    .limit(1)
  return (data?.[0] as { url?: string } | undefined)?.url ?? null
}

async function findPlan(db: Client, input: string): Promise<string | null> {
  const ref = planRefFromInput(input)
  if (!ref) return null
  if ("id" in ref) return ref.id
  const { data: address } = await db.from("trip_addresses").select("itinerary_id").eq("address", ref.address).maybeSingle()
  if (address?.itinerary_id) return address.itinerary_id as string
  const { data: bySlug } = await db.from("itineraries").select("id").eq("slug", ref.address).maybeSingle()
  return (bySlug?.id as string | undefined) ?? null
}

async function describe(db: Client, id: string) {
  const { data: plan } = await db.from("itineraries").select("id, title, slug, location").eq("id", id).maybeSingle()
  if (!plan) return null
  return { ...plan, cover_url: await coverOf(db, id), problems: (await problemsFor(db, id)) ?? [MIGRATION_MISSING] }
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const db = auth.adminClient

  const lookup = new URL(request.url).searchParams.get("plan")
  if (lookup !== null) {
    const id = await findPlan(db, lookup)
    const plan = id ? await describe(db, id) : null
    if (!plan) return NextResponse.json({ error: "no plan found for that link" }, { status: 404 })
    return NextResponse.json({ plan })
  }

  const { data, error } = await db
    .from("homepage_features")
    .select("position, itinerary_id, card_url, card_url_2x, card_source, card_width, card_height")
    .order("position", { ascending: true })
  if (error) return NextResponse.json({ error: MIGRATION_MISSING }, { status: 500 })

  const plans = []
  for (const row of data ?? []) {
    const plan = await describe(db, row.itinerary_id)
    if (plan) plans.push({ ...plan, ...row, id: row.itinerary_id })
  }
  return NextResponse.json({ plans })
}

interface SavedPlan {
  id: string
  card_url: string | null
  card_url_2x: string | null
  card_source: string | null
  card_width: number | null
  card_height: number | null
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null)

export async function PUT(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return auth.response
  const db = auth.adminClient
  const body = await readJson(request)

  if (!Array.isArray(body.plans)) return NextResponse.json({ error: "send plans: a list of up to 3" }, { status: 400 })
  if (body.plans.length > 3) return NextResponse.json({ error: "the homepage shows 3 at most" }, { status: 400 })

  const plans: SavedPlan[] = body.plans.map((p: any) => ({
    id: String(p?.id ?? ""),
    card_url: text(p?.card_url),
    card_url_2x: text(p?.card_url_2x),
    card_source: text(p?.card_source),
    card_width: int(p?.card_width),
    card_height: int(p?.card_height),
  }))
  if (new Set(plans.map((p) => p.id)).size !== plans.length) {
    return NextResponse.json({ error: "a plan can only be in the list once" }, { status: 400 })
  }

  // Homepage copies must be files from this plan's own folder.
  const bucketPrefix = (id: string) => `/storage/v1/object/public/cover-media/${id}/`
  for (const plan of plans) {
    for (const url of [plan.card_url, plan.card_url_2x]) {
      if (url && !url.includes(bucketPrefix(plan.id))) {
        return NextResponse.json({ error: "a homepage photo has to come from the plan's own cover photos" }, { status: 400 })
      }
    }
  }

  for (const plan of plans) {
    const problems = await problemsFor(db, plan.id)
    if (problems === null) return NextResponse.json({ error: MIGRATION_MISSING }, { status: 500 })
    if (problems.length > 0) {
      return NextResponse.json({ error: `can't feature it: ${problems.join(", ")}`, id: plan.id, problems }, { status: 400 })
    }
  }

  const { data: before } = await db.from("homepage_features").select("*").order("position")

  const { error: clearError } = await db.from("homepage_features").delete().gte("position", 1)
  if (clearError) return NextResponse.json({ error: MIGRATION_MISSING }, { status: 500 })
  if (plans.length > 0) {
    const now = new Date().toISOString()
    const { error } = await db.from("homepage_features").insert(
      plans.map((plan, i) => ({
        position: i + 1,
        itinerary_id: plan.id,
        card_url: plan.card_url,
        card_url_2x: plan.card_url_2x,
        card_source: plan.card_source,
        card_width: plan.card_width,
        card_height: plan.card_height,
        set_by: auth.user.id,
        set_at: now,
      })),
    )
    if (error) {
      // Put the old list back rather than leave the homepage empty.
      if (before?.length) await db.from("homepage_features").insert(before)
      return NextResponse.json({ error: "couldn't save it: " + error.message }, { status: 500 })
    }
  }

  await logAdminAction({
    actorId: auth.user.id,
    action: "homepage_featured_changed",
    targetType: "settings",
    targetId: "homepage_featured",
    targetLabel: "featured on homepage",
    before: { plans: (before ?? []).map((r: any) => r.itinerary_id) },
    after: { plans: plans.map((p) => p.id) },
    ip: getClientIp(request),
  })
  return NextResponse.json({ success: true })
}
