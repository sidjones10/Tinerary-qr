"use client"

import { LayoutList, Images } from "lucide-react"
import { DISCOVER_VIEWS, type DiscoverView } from "@/lib/discover-view"
import { cn } from "@/lib/utils"

const ICONS = { plans: LayoutList, photos: Images } as const

/**
 * Story 68b: the two-option switch at the top of discover. Both words are
 * always visible and the active one is filled. Each is a real button, so it
 * is reachable by keyboard; screen readers hear "discover view, group" and
 * which of the two is pressed.
 */
export function ViewToggle({
  view,
  onChange,
  className,
}: {
  view: DiscoverView
  onChange: (next: DiscoverView) => void
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label="discover view"
      data-view-toggle
      className={cn("inline-grid min-h-[44px] grid-cols-2 rounded-full border-2 border-brand-ink bg-white p-0.5", className)}
    >
      {DISCOVER_VIEWS.map((option) => {
        const Icon = ICONS[option.value]
        const active = view === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex min-w-[88px] items-center justify-center gap-1.5 rounded-full px-4 text-[15px] font-semibold text-brand-ink",
              active ? "bg-brand" : "hover:bg-brand-tint",
            )}
          >
            <Icon className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
