import { cn } from "@/lib/utils"
import { BrandCard } from "./brand-card"

/** One grey block. Size it with classes. Hidden from screen readers: announce loading once, on the region. */
export function SkeletonBlock({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("brand-skeleton block", className)} />
}

/** Lines of text. The last one is short, like a paragraph's. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={cn("brand-skeleton block h-3", i === lines - 1 && lines > 1 ? "w-2/3" : "w-full")} />
      ))}
    </span>
  )
}

export function SkeletonAvatar({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = size === "sm" ? "h-7 w-7" : size === "lg" ? "h-20 w-20" : "h-10 w-10"
  return <SkeletonBlock className={cn("shrink-0 rounded-full", box)} />
}

/** A card with a cover, a title and two pills, in the outline it will have once loaded. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <BrandCard flat aria-hidden="true" className={cn("overflow-hidden border-brand-line", className)}>
      <SkeletonBlock className="aspect-[16/9] w-full rounded-none" />
      <div className="flex flex-col gap-3 p-4">
        <SkeletonBlock className="h-5 w-3/4" />
        <SkeletonText lines={2} />
        <div className="flex gap-2">
          <SkeletonBlock className="h-7 w-24 rounded-full" />
          <SkeletonBlock className="h-7 w-20 rounded-full" />
        </div>
      </div>
    </BrandCard>
  )
}

/** A day card's shape: a heading and a few numbered rows. */
export function SkeletonDayCard({ stops = 3, className }: { stops?: number; className?: string }) {
  return (
    <BrandCard flat aria-hidden="true" className={cn("border-brand-line p-4 sm:p-5", className)}>
      <SkeletonBlock className="h-5 w-24" />
      <div className="mt-3 flex flex-col gap-4">
        {Array.from({ length: stops }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <SkeletonBlock className="h-7 w-7 shrink-0 rounded-full" />
            <SkeletonText lines={2} className="flex-1" />
          </div>
        ))}
      </div>
    </BrandCard>
  )
}

/** Wrap a loading area so it is announced once, with real words. */
export function SkeletonRegion({ label = "loading", children, className }: { label?: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}
