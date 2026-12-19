"use client"

import Link from "next/link"
import { ArrowLeft, ChevronDown, ChevronLeft, MapPin, Plus, X } from "lucide-react"
import { StartLink } from "@/components/start/start-link"
import { chipText, moreCountText } from "@/lib/discover-place"
import { tripPath } from "@/lib/trip-link"
import { cn } from "@/lib/utils"

/**
 * Story 67, place mode: the pieces drawn from the "discover loop" design.
 * The place's name is shown as its owner typed it.
 */

/** Pinned at the top while in place mode: "amsterdam · 14 plans ×". */
export function PlaceChip({ label, count, onLeave }: { label: string; count: number; onLeave: () => void }) {
  return (
    <section aria-label={`plans for ${label}`} className="flex min-w-0 max-w-full flex-none">
      <div className="inline-flex max-w-full items-center gap-1 rounded-full border-2 border-brand-ink bg-white py-1 pl-3.5 pr-1 shadow-[3px_3px_0_var(--brand-ink)]">
        <MapPin className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
        <span className="min-w-0 truncate text-[15px] font-bold" aria-live="polite">
          {chipText(label, count)}
        </span>
        <button
          type="button"
          onClick={onLeave}
          aria-label={`leave ${label}, back to everything`}
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full hover:bg-brand-tint"
        >
          <X className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

/**
 * Under a plan's actions: "more amsterdam plans · 13 more" when other public
 * plans share its place, "the only marfa plan so far" when none do, and "see
 * the original" on a stolen copy whose original is on discover.
 */
export function PlanPlaceFooter({
  label,
  others,
  onMore,
  original,
}: {
  label: string
  /** Other public plans for this place; null when the plan has no place. */
  others: number | null
  onMore: () => void
  original: { id: string; slug: string | null } | null
}) {
  if (!original && (others === null || !label)) return null
  return (
    <div className="flex flex-none flex-col gap-2">
      {original && (
        <Link href={tripPath(original)} className="inline-flex min-h-[44px] items-center self-start text-sm font-semibold underline underline-offset-2">
          see the original
        </Link>
      )}
      {label && others !== null && others > 0 && (
        <button
          type="button"
          onClick={onMore}
          className="flex h-11 w-full flex-none items-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 text-[15px] font-bold text-brand-ink hover:bg-brand-tint"
        >
          <ChevronDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.75} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">more {label} plans</span>
          <span className="flex-none text-sm font-semibold text-brand-muted">{moreCountText(others)}</span>
        </button>
      )}
      {label && others === 0 && (
        // Story 88: the smallest phones drop this note so the card fits one screen.
        <p className="rounded-2xl border-2 border-dashed border-brand-ink bg-white px-4 py-2.5 text-brand-ink [@container(max-height:400px)]:hidden">
          <span className="block font-display text-[15px] font-bold">the only {label} plan so far</span>
          <span className="block text-[13px] leading-[18px] text-brand-muted">nothing else to scroll to here. steal it and make the second.</span>
        </p>
      )}
    </div>
  )
}

/** After the last plan for a place: "that’s every amsterdam plan". */
export function PlaceEndCard({
  label,
  count,
  onLeave,
  className,
  pageHref,
}: {
  label: string
  count: number
  onLeave: () => void
  className?: string
  /** Story 105: the place's own page, /places/<town>. */
  pageHref?: string | null
}) {
  return (
    <div className={cn("flex flex-col justify-center gap-4 rounded-3xl bg-white px-4 py-6 text-brand-ink", className)}>
      <div aria-hidden="true" className="flex items-center">
        {[1, 2, 3].map((n) => (
          <span key={n} className="flex items-center">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-ink text-[13px] font-bold text-white">{n}</span>
            <span className="h-0 w-4 border-t-2 border-dashed border-brand-ink" />
          </span>
        ))}
        <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-brand-ink text-[13px] font-bold">✓</span>
      </div>
      <h2 className="break-words font-display text-[30px] font-bold leading-[34px] tracking-[-0.01em]">that’s every {label} plan</h2>
      <p className="text-[15px] leading-[22px] text-brand-muted">you’ve seen all {count}. think yours would be better?</p>
      {pageHref && (
        <Link href={pageHref} className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4">
          see every {label} plan on one page
        </Link>
      )}
      <StartLink className="bg-brand flex h-14 w-full items-center justify-center gap-2 rounded-full border-2 border-brand-ink font-display text-lg font-bold">
        <Plus className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
        start one
      </StartLink>
      <button
        type="button"
        onClick={onLeave}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white font-display text-base font-bold hover:bg-brand-tint"
      >
        <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={2.75} aria-hidden="true" />
        back to everything
      </button>
    </div>
  )
}

/** Story 107: "swipe left for more lisbon", once, over the card's right side. */
export function SwipeHint({ text, className }: { text: string; className?: string }) {
  return (
    <p
      role="status"
      data-swipe-hint
      className={cn(
        "pointer-events-none absolute right-4 top-[22%] z-10 flex max-w-[calc(100%-2rem)] items-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-3.5 py-2 text-[15px] font-bold text-brand-ink shadow-[3px_3px_0_var(--brand-ink)] motion-safe:animate-in motion-safe:fade-in",
        className,
      )}
    >
      <ChevronLeft className="h-[18px] w-[18px] flex-none" strokeWidth={2.75} aria-hidden="true" />
      <span className="as-typed min-w-0">{text}</span>
    </p>
  )
}
