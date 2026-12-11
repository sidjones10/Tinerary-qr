"use client"

import { useCallback } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { EXCLUDED_HELP, changeText, type MetricDefinition } from "@/lib/admin-metrics"

/**
 * Story 80: "count test and staff accounts". Kept in the address
 * (?include=all) so every admin page that shows numbers agrees, and a link
 * keeps the choice.
 */
export function useIncludeExcluded(): [boolean, (next: boolean) => void] {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const include = params?.get("include") === "all"
  const set = useCallback(
    (next: boolean) => {
      const q = new URLSearchParams(params?.toString() ?? "")
      if (next) q.set("include", "all")
      else q.delete("include")
      const qs = q.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [params, router, pathname],
  )
  return [include, set]
}

export function CountingSwitch({
  include,
  onChange,
  excludedCount,
}: {
  include: boolean
  onChange: (next: boolean) => void
  excludedCount?: number
}) {
  return (
    <div className="flex max-w-xl flex-col gap-1">
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium text-[#2c2420] dark:text-foreground">
        <input
          type="checkbox"
          role="switch"
          aria-checked={include}
          checked={include}
          onChange={(e) => onChange(e.target.checked)}
          className="h-5 w-5 accent-[#d97a4a]"
        />
        count test and staff accounts
        {typeof excludedCount === "number" && (
          <span className="font-normal text-[#2c2420]/60 dark:text-foreground/60">
            ({excludedCount} {excludedCount === 1 ? "account" : "accounts"})
          </span>
        )}
      </label>
      <p className="text-xs text-[#2c2420]/60 dark:text-foreground/60">{EXCLUDED_HELP}</p>
    </div>
  )
}

/** One number with its definition: on hover (title) and in a help line. */
export function MetricTile({
  def,
  value,
  previous,
  previousLabel = "before",
}: {
  def: MetricDefinition
  value: number
  previous?: number
  previousLabel?: string
}) {
  return (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-2xl border border-[#2c2420]/10 bg-white/70 p-4 dark:bg-card/70"
      title={def.help}
      data-metric={def.key}
    >
      <p className="text-sm font-medium text-[#2c2420]/70 dark:text-foreground/70">{def.label}</p>
      <p className="font-display text-3xl font-bold tabular-nums text-[#2c2420] dark:text-foreground">{value.toLocaleString()}</p>
      {typeof previous === "number" && (
        <p className="text-xs text-[#2c2420]/60 dark:text-foreground/60">
          {previous.toLocaleString()} {previousLabel} · {changeText(value, previous)}
        </p>
      )}
      <p className="text-xs leading-snug text-[#2c2420]/60 dark:text-foreground/60">{def.help}</p>
    </div>
  )
}
