"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { WEEKLY_METRICS, changeText, weekColumns, weekLabel, type WeekColumn, type WeeklyMetricRow } from "@/lib/admin-metrics"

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
