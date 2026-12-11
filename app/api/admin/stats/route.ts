import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { metricMap, planMetrics, rangeWindow, type MetricRow, type RangeKey } from "@/lib/admin-metrics"
import { maskEmailsDeep } from "@/lib/mask-email"

export async function GET(request: NextRequest) {
  try {
    // Authenticate the caller
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    // Verify admin privileges
    const { data: profile } = await supabase
      .from("profiles")
      .select("is_admin, role")
      .eq("id", user.id)
      .single()

    if (!profile?.is_admin && profile?.role !== "admin") {
      return NextResponse.json({ error: "Admin access required" }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const timeRange = searchParams.get("timeRange") || "30d"

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 })
    }

    // Service role client bypasses RLS — admin sees ALL data
    const adminClient = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const includeExcluded = searchParams.get("include") === "all"
    const range = (["7d", "30d", "90d"].includes(timeRange) ? timeRange : "30d") as RangeKey
    const { from, to, previousFrom, previousTo } = rangeWindow(range)

    // Every count comes from admin_metrics() (story 80), called with the
    // admin's own session so the database can check who is asking.
    const metricsFor = async (a: Date | string, b: Date | string) => {
      const { data, error } = await supabase.rpc("admin_metrics", {
        p_from: typeof a === "string" ? a : a.toISOString(),
        p_to: typeof b === "string" ? b : b.toISOString(),
        p_include_excluded: includeExcluded,
      })
      if (error) throw error
      return metricMap(data as MetricRow[])
    }

    const [period, previous, totals, excludedResult, profilesResult, topItinerariesResult] = await Promise.all([
      metricsFor(from, to),
      metricsFor(previousFrom, previousTo),
      metricsFor("-infinity", "infinity"),
      supabase.rpc("admin_excluded_accounts"),
      adminClient.from("profiles").select("id, name, username, email, avatar_url, created_at").order("created_at", { ascending: true }),
      adminClient.from("itineraries").select(`
        id, title, user_id,
        profiles!itineraries_user_id_fkey (name, username),
        itinerary_metrics (view_count, save_count, like_count, share_count)
      `).eq("is_public", true).order("created_at", { ascending: false }).limit(40),
    ])

    const excluded = new Set(((excludedResult.data as { user_id: string }[] | null) ?? []).map((r) => r.user_id))
    const counted = (userId: string | null | undefined) => includeExcluded || !userId || !excluded.has(userId)
    const people = ((profilesResult.data as any[]) ?? []).filter((p) => counted(p.id))

    const userGrowth = processUserGrowth(people)

    // Newest people, with plans counted the same way their profile does.
    const newest = people.slice(-5).reverse()
    const { data: planCounts } = newest.length
      ? await supabase.rpc("admin_people_plan_counts", { p_user_ids: newest.map((u) => u.id) })
      : { data: [] }
    const countsById = new Map(((planCounts as any[]) ?? []).map((r) => [r.user_id, r]))
    const recentUsers = newest.map((u: any) => {
      const c = countsById.get(u.id)
      return {
        id: u.id,
        name: u.name || u.username || "someone",
        username: u.username || "",
        email: u.email || "",
        avatar_url: u.avatar_url,
        joined: formatRelativeTime(u.created_at),
        plans: Number(c?.plans) || 0,
        publicPlans: Number(c?.public_plans) || 0,
      }
    })

    const topItineraries = ((topItinerariesResult.data as any[]) ?? [])
      .filter((item) => counted(item.user_id))
      .map((item: any) => {
        const m = planMetrics(item.itinerary_metrics)
        return {
          id: item.id,
          title: item.title,
          views: m.view_count,
          likes: m.like_count,
          saves: m.save_count,
          shares: m.share_count,
          creator: item.profiles?.name || item.profiles?.username || "someone",
          creatorId: item.user_id,
        }
      })
      .sort((a, b) => b.views - a.views)
      .slice(0, 4)

    // Story 81: no full address leaves this route.
    return NextResponse.json(maskEmailsDeep({
      range,
      includeExcluded,
      period,
      previous,
      totals,
      excludedCount: excluded.size,
      userGrowth,
      recentUsers,
      topItineraries,
    }))
  } catch (error: any) {
    console.error("Admin stats error:", error)
    return NextResponse.json({ error: "An unexpected error occurred" }, { status: 500 })
  }
}

function processUserGrowth(users: { created_at: string }[]): { month: string; users: number }[] {
  const months: { [key: string]: number } = {}
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

  const now = new Date()
  for (let i = 7; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${date.getFullYear()}-${date.getMonth()}`
    months[key] = 0
  }

  users.forEach((user) => {
    const date = new Date(user.created_at)
    const key = `${date.getFullYear()}-${date.getMonth()}`
    if (key in months) {
      months[key]++
    }
  })

  let runningTotal = 0
  const sortedKeys = Object.keys(months).sort()

  const firstTrackedDate = sortedKeys[0]
  const [year, month] = firstTrackedDate.split("-").map(Number)
  const firstDate = new Date(year, month, 1)
  const usersBeforePeriod = users.filter(u => new Date(u.created_at) < firstDate).length
  runningTotal = usersBeforePeriod

  return sortedKeys.map((key) => {
    runningTotal += months[key]
    const [, month] = key.split("-").map(Number)
    return {
      month: monthNames[month],
      users: runningTotal,
    }
  })
}

function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMs / 3600000)
  const diffDays = Math.floor(diffMs / 86400000)

  if (diffMins < 60) return `${diffMins} min ago`
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? "s" : ""} ago`
  if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`
  return date.toLocaleDateString()
}
