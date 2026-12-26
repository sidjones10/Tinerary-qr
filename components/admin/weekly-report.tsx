"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { DISCOVER_FULL_METRICS, DISCOVER_PLACE_METRICS, DISCOVER_VIEW_ROWS, perVisit, stealsPerVisit, WEEKLY_METRICS, changeText, weekColumns, weekLabel, type WeekColumn, type WeeklyMetricRow } from "@/lib/admin-metrics"

/** Loads admin_weekly_report(): this week so far plus `fullWeeks` full weeks before it. */
export function useWeeklyReport(fullWeeks: number, includeExcluded: boolean) {
  const [weeks, setWeeks] = useState<WeekColumn[] | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let cancelled = false
    setWeeks(null)
    setError("")
    createClient()
      .rpc("admin_weekly_report", { p_weeks: fullWeeks, p_include_excluded: includeExcluded })
      .then(({ data, error: rpcError }) => {
        if (cancelled) return
        if (rpcError) setError("couldn't load the numbers. refresh to try again.")
        else setWeeks(weekColumns(data as WeeklyMetricRow[]))
      })
    return () => {
      cancelled = true
    }
  }, [fullWeeks, includeExcluded])
  return { weeks, error }
}

/**
 * The Monday report: last week (Monday to Sunday, central time) beside the
 * week before, with this week so far. Every row's definition is under it.
 */
export function WeeklyReportTable({ weeks }: { weeks: WeekColumn[] }) {
  const [thisWeek, lastWeek, weekBefore] = weeks
  if (!lastWeek) return null
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#2c2420]/10 bg-white/70 dark:bg-card/70">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">weekly report</caption>
        <thead>
          <tr className="border-b border-[#2c2420]/10 text-left align-bottom">
            <th scope="col" className="px-4 py-3 font-semibold">figure</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">
              last week
              <span className="block text-xs font-normal text-[#2c2420]/60 dark:text-foreground/60">{weekLabel(lastWeek.weekStart)}</span>
            </th>
            {weekBefore && (
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                week before
                <span className="block text-xs font-normal text-[#2c2420]/60 dark:text-foreground/60">{weekLabel(weekBefore.weekStart)}</span>
              </th>
            )}
            {weekBefore && (
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                change
              </th>
            )}
            {thisWeek && (
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                this week so far
                <span className="block text-xs font-normal text-[#2c2420]/60 dark:text-foreground/60">from {weekLabel(thisWeek.weekStart).split(" – ")[0]}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {WEEKLY_METRICS.map((def) => (
            <tr key={def.key} className="border-b border-[#2c2420]/5 align-top last:border-0" data-metric={def.key}>
              <th scope="row" className="min-w-[14rem] px-4 py-3 text-left font-medium" title={def.help}>
                {def.label}
                <span className="mt-0.5 block max-w-md text-xs font-normal leading-snug text-[#2c2420]/60 dark:text-foreground/60">{def.help}</span>
              </th>
              <td className="px-4 py-3 text-right text-base font-semibold tabular-nums">{lastWeek.values[def.key]}</td>
              {weekBefore && <td className="px-4 py-3 text-right tabular-nums">{weekBefore.values[def.key]}</td>}
              {weekBefore && (
                <td className="px-4 py-3 text-right tabular-nums">{changeText(lastWeek.values[def.key], weekBefore.values[def.key])}</td>
              )}
              {thisWeek && <td className="px-4 py-3 text-right tabular-nums">{thisWeek.values[def.key]}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Many weeks at once, newest first: the growth page's history. */
export function WeeklyHistoryTable({ weeks }: { weeks: WeekColumn[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left align-bottom">
            <th scope="col" className="px-3 py-2">week of</th>
            {WEEKLY_METRICS.map((def) => (
              <th key={def.key} scope="col" className="px-3 py-2 text-right" title={def.help}>
                {def.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={week.weekStart} className="border-b last:border-0">
              <th scope="row" className="px-3 py-2 text-left font-medium">
                {weekLabel(week.weekStart)}
                {i === 0 && <span className="block text-xs font-normal text-muted-foreground">so far</span>}
              </th>
              {WEEKLY_METRICS.map((def) => (
                <td key={def.key} className="px-3 py-2 text-right tabular-nums">
                  {week.values[def.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Story 101: discover's standard and full-screen views side by side, last
 * week and the week before, with plans seen, saves and steals per visit in
 * each view. Review after 60 days.
 */
export function DiscoverViewsTable({ weeks }: { weeks: WeekColumn[] }) {
  const [, lastWeek, weekBefore] = weeks
  if (!lastWeek) return null
  const cell = "px-4 py-3 text-right tabular-nums"
  const v = lastWeek.values
  return (
    <section aria-labelledby="discover-views" className="mt-8">
      <h2 id="discover-views" className="mb-1 text-lg font-semibold">
        discover: standard and full screen
      </h2>
      <p className="mb-3 max-w-2xl text-sm text-[#2c2420]/60 dark:text-foreground/60">
        standard is the feed as it always was; full screen is one plan per screen, photos edge to edge. counted from the day full screen shipped.
        figures are {weekLabel(lastWeek.weekStart)}
        {weekBefore ? `; the prior week is ${weekLabel(weekBefore.weekStart)}` : ""}.
      </p>
      <div className="overflow-x-auto rounded-2xl border border-[#2c2420]/10 bg-white/70 dark:bg-card/70">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">discover views, last week and the week before</caption>
          <thead>
            <tr className="border-b border-[#2c2420]/10 text-left align-bottom">
              <th scope="col" className="px-4 py-3 font-semibold">figure</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">standard</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">per visit</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">full screen</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">per visit</th>
              {weekBefore && <th scope="col" className="px-4 py-3 text-right font-semibold">standard, prior week</th>}
              {weekBefore && <th scope="col" className="px-4 py-3 text-right font-semibold">full screen, prior week</th>}
            </tr>
          </thead>
          <tbody>
            {DISCOVER_VIEW_ROWS.map((row) => (
              <tr key={row.label} className="border-b border-[#2c2420]/5 align-top" data-metric={row.standard.replace(/_standard$/, "")}>
                <th scope="row" className="min-w-[14rem] px-4 py-3 text-left font-medium" title={row.help}>
                  {row.label}
                  <span className="mt-0.5 block max-w-md text-xs font-normal leading-snug text-[#2c2420]/60 dark:text-foreground/60">{row.help}</span>
                </th>
                <td className={cn(cell, "text-base font-semibold")}>{v[row.standard]}</td>
                <td className={cell}>{row.perVisit ? perVisit(v[row.standard], v.discover_visits_standard) : ""}</td>
                <td className={cn(cell, "text-base font-semibold")}>{v[row.full]}</td>
                <td className={cell}>{row.perVisit ? perVisit(v[row.full], v.discover_visits_full) : ""}</td>
                {weekBefore && <td className={cell}>{weekBefore.values[row.standard]}</td>}
                {weekBefore && <td className={cell}>{weekBefore.values[row.full]}</td>}
              </tr>
            ))}
            {/* Story 119: if this stays at zero through the beta, what the first card does is revisited. */}
            <tr className="border-b border-[#2c2420]/5 align-top" data-metric="discover_steals_per_visit">
              <th scope="row" className="min-w-[14rem] px-4 py-3 text-left font-medium">
                steals per discover visit
                <span className="mt-0.5 block max-w-md text-xs font-normal leading-snug text-[#2c2420]/60 dark:text-foreground/60">
                  steals started on discover, in either view, divided by discover visits.
                </span>
              </th>
              <td colSpan={4} className={cn(cell, "text-base font-semibold")}>{stealsPerVisit(v)}</td>
              {weekBefore && <td colSpan={2} className={cell}>{stealsPerVisit(weekBefore.values)}</td>}
            </tr>
            {[...DISCOVER_FULL_METRICS, ...DISCOVER_PLACE_METRICS].map((def) => (
              <tr key={def.key} className="border-b border-[#2c2420]/5 align-top last:border-0" data-metric={def.key}>
                <th scope="row" className="min-w-[14rem] px-4 py-3 text-left font-medium" title={def.help}>
                  {def.label}
                  <span className="mt-0.5 block max-w-md text-xs font-normal leading-snug text-[#2c2420]/60 dark:text-foreground/60">{def.help}</span>
                </th>
                <td colSpan={4} className={cn(cell, "text-base font-semibold")}>
                  {v[def.key]}
                  {def.key === "discover_visits_entered_full" && v.discover_visits > 0 && (
                    <span className="ml-2 text-sm font-normal">({Math.round((v.discover_visits_entered_full / v.discover_visits) * 100)}% of visits)</span>
                  )}
                </td>
                {weekBefore && (
                  <td colSpan={2} className={cell}>
                    {weekBefore.values[def.key]}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
