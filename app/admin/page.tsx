"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import {
  Eye,
  Heart,
  Share2,
  ArrowUpRight,
  Clock,
  Menu,
  Loader2,
  AlertCircle,
} from "lucide-react"
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { CountingSwitch, MetricTile, useIncludeExcluded } from "@/components/admin/admin-numbers"
import { TOTAL_METRICS, WEEKLY_METRICS } from "@/lib/admin-metrics"
import { AdminSidebar } from "@/components/admin/admin-sidebar"
import { useAdminStats } from "@/hooks/use-admin-stats"

function formatNumber(num: number): string {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + "M"
  } else if (num >= 1000) {
    return (num / 1000).toFixed(1) + "K"
  }
  return num.toString()
}

export default function AdminDashboard() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  )
}

const RANGE_LABEL = { "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days" } as const

function Dashboard() {
  const [timeRange, setTimeRange] = useState<"7d" | "30d" | "90d">("30d")
  const [includeExcluded, setIncludeExcluded] = useIncludeExcluded()
  const { stats, isLoading, error } = useAdminStats(timeRange, includeExcluded)

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#ffb88c] mx-auto mb-4" />
          <p className="text-[#2c2420]/60">Loading dashboard...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Failed to load dashboard data: {error}
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="p-4 lg:p-8 max-w-[1400px] mx-auto">
      {/* Mobile header */}
      <div className="lg:hidden flex items-center justify-between mb-6">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="bg-white/70 dark:bg-card/70" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-[240px]">
            <AdminSidebar />
          </SheetContent>
        </Sheet>
        <span className="font-bold text-lg text-[#2c2420]">Dashboard</span>
        <Avatar className="h-8 w-8">
          <AvatarFallback className="bg-[#ffb88c]/30 text-[#d97a4a] text-xs">AD</AvatarFallback>
        </Avatar>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#2c2420] tracking-tight">
            dashboard
          </h1>
          <p className="text-[#2c2420]/60 text-sm mt-1">
            every number here is defined once and matches the weekly report.
          </p>
        </div>
        <div className="flex gap-1 bg-white/60 dark:bg-card/60 rounded-xl p-1 border border-[#2c2420]/5">
          {(["7d", "30d", "90d"] as const).map((range) => (
            <button
              key={range}
              onClick={() => setTimeRange(range)}
              aria-pressed={timeRange === range}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                timeRange === range
                  ? "bg-[#2c2420] text-white shadow-sm"
                  : "text-[#2c2420]/50 hover:text-[#2c2420]/80"
              }`}
            >
              {range === "7d" ? "7 days" : range === "30d" ? "30 days" : "90 days"}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6">
        <CountingSwitch include={includeExcluded} onChange={setIncludeExcluded} excludedCount={stats?.excludedCount} />
      </div>

      {/* Story 80: the same figures as the weekly report, for the chosen period. */}
      <h2 className="mb-3 text-lg font-semibold text-[#2c2420]">{RANGE_LABEL[timeRange]}</h2>
      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        {WEEKLY_METRICS.map((def) => (
          <MetricTile
            key={def.key}
            def={def}
            value={stats?.period[def.key] ?? 0}
            previous={stats?.previous[def.key] ?? 0}
            previousLabel="the period before"
          />
        ))}
      </div>
      <h2 className="mb-3 text-lg font-semibold text-[#2c2420]">all time</h2>
      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:gap-4">
        {TOTAL_METRICS.map((def) => (
          <MetricTile key={def.key} def={def} value={stats?.totals[def.key] ?? 0} />
        ))}
      </div>
      <p className="mb-8 text-sm text-[#2c2420]/70">
        <Link href={`/admin/weekly-report${includeExcluded ? "?include=all" : ""}`} className="font-medium underline underline-offset-2">
          monday report: last week beside the week before
        </Link>
      </p>

      {/* User growth chart */}
      <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5 p-5 mb-8">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="font-semibold text-[#2c2420]">people over time</h3>
            <p className="text-xs text-[#2c2420]/40 mt-0.5">every account, month by month, by the same rule as "people"</p>
          </div>
        </div>
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={stats?.userGrowth || []} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="userGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffb88c" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#ffb88c" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#2c2420" strokeOpacity={0.05} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#2c2420", fillOpacity: 0.4 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#2c2420", fillOpacity: 0.4 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  background: "#2c2420",
                  border: "none",
                  borderRadius: "10px",
                  color: "#fff",
                  fontSize: "12px",
                  padding: "8px 12px",
                }}
                labelStyle={{ color: "#ffb88c", fontWeight: 600 }}
              />
              <Area
                type="monotone"
                dataKey="users"
                stroke="#ffb88c"
                strokeWidth={2.5}
                fill="url(#userGradient)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bottom row: recent users + top itineraries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent users */}
        <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#2c2420]">newest people</h3>
              <p className="text-xs text-[#2c2420]/40 mt-0.5">"public" is what their profile shows everyone else</p>
            </div>
            <Button variant="ghost" size="sm" className="text-xs text-[#ffb88c] hover:text-[#d97a4a] hover:bg-[#ffb88c]/10 bg-transparent" asChild>
              <Link href="/admin/users">
                View all
                <ArrowUpRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
          <div className="space-y-3">
            {stats?.recentUsers?.length === 0 && (
              <p className="text-sm text-[#2c2420]/40 text-center py-4">No users yet</p>
            )}
            {stats?.recentUsers?.map((user) => (
              <div key={user.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[#ffb88c]/5 transition-colors">
                <Avatar className="h-9 w-9">
                  <AvatarImage src={user.avatar_url || undefined} alt={user.name} />
                  <AvatarFallback className="bg-[#ffb88c]/20 text-[#d97a4a] text-xs font-semibold">
                    {user.name.split(" ").map(n => n[0]).join("").toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#2c2420] truncate">{user.name}</p>
                  <p className="text-xs text-[#2c2420]/60 truncate">{user.username ? `@${user.username}` : ""}</p>
                </div>
                <div className="text-right shrink-0">
                  <div className="flex items-center gap-1 text-xs text-[#2c2420]/40">
                    <Clock className="h-3 w-3" />
                    {user.joined}
                  </div>
                  <p className="text-xs text-[#2c2420]/60 mt-0.5" title="trips and events: every plan, private and public. public: what their profile shows.">
                    {user.plans} {user.plans === 1 ? "plan" : "plans"} · {user.publicPlans} public
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top itineraries */}
        <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#2c2420]">Top Trips</h3>
              <p className="text-xs text-[#2c2420]/40 mt-0.5">Most viewed travel plans</p>
            </div>
            <Button variant="ghost" size="sm" className="text-xs text-[#ffb88c] hover:text-[#d97a4a] hover:bg-[#ffb88c]/10 bg-transparent" asChild>
              <Link href="/admin/itineraries">
                View all
                <ArrowUpRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
          <div className="space-y-3">
            {stats?.topItineraries?.length === 0 && (
              <p className="text-sm text-[#2c2420]/40 text-center py-4">No trips yet</p>
            )}
            {stats?.topItineraries?.map((item, idx) => (
              <Link
                key={item.id}
                href={`/event/${item.id}`}
                className="flex items-start gap-3 px-3 py-3 rounded-xl hover:bg-[#ffb88c]/5 transition-colors block"
              >
                <div className="flex items-center justify-center h-9 w-9 rounded-xl bg-gradient-to-br from-[#ffb88c]/20 to-[#ff9a8b]/20 shrink-0">
                  <span className="text-sm font-bold text-[#d97a4a]">#{idx + 1}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#2c2420] leading-snug truncate">{item.title}</p>
                  <p className="text-xs text-[#2c2420]/40 mt-0.5">by {item.creator}</p>
                </div>
                <div className="text-right shrink-0">
                  <div className="flex items-center gap-2 text-xs text-[#2c2420]/60">
                    <span className="flex items-center gap-0.5" title="Views">
                      <Eye className="h-3 w-3" />
                      {formatNumber(item.views)}
                    </span>
                    <span className="flex items-center gap-0.5" title="Likes">
                      <Heart className="h-3 w-3" />
                      {item.likes}
                    </span>
                    <span className="flex items-center gap-0.5" title="Shares">
                      <Share2 className="h-3 w-3" />
                      {item.shares}
                    </span>
                  </div>
                  <p className="text-xs text-[#2c2420]/40 mt-0.5">{item.saves} saves</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
