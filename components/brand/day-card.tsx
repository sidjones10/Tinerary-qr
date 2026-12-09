import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { BrandCard } from "./brand-card"
import { StopNumber } from "./stop-pill"

export interface DayCardStop {
  id: string
  title: string
  /** Shown only when one was set. Never invented. */
  time?: string | null
  place?: string | null
}

/**
 * One day of a trip, or the whole of a one-day event: a heading and its
 * stops, numbered in order. A white working surface.
 */
export function DayCard({
  heading,
  detail,
  stops,
  startAt = 1,
  empty = "nothing planned yet",
  headingLevel: Heading = "h3",
  className,
  children,
}: {
  /** "day 1". Leave out for a one-day event. */
  heading?: ReactNode
  /** The date beside the heading, e.g. "sat, feb 27". */
  detail?: ReactNode
  stops: DayCardStop[]
  /** Number of the first stop, when numbering runs on across days. */
  startAt?: number
  empty?: ReactNode
  headingLevel?: "h2" | "h3" | "h4"
  className?: string
  children?: ReactNode
}) {
  return (
    <BrandCard as="section" className={cn("p-4 sm:p-5", className)}>
      {(heading || detail) && (
        <Heading className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {heading && <span className="brand-heading brand-text-subheading">{heading}</span>}
          {detail && <span className="brand-text-small text-brand-muted">{detail}</span>}
        </Heading>
      )}
      {stops.length === 0 ? (
        <p className={cn("brand-text-small text-brand-muted", (heading || detail) && "mt-2")}>{empty}</p>
      ) : (
        <ol className={cn("flex flex-col", (heading || detail) && "mt-3")}>
          {stops.map((stop, i) => (
            <li key={stop.id} className="flex min-h-[44px] items-start gap-3 border-t border-brand-line py-2.5 first:border-t-0 first:pt-0 last:pb-0">
              <StopNumber number={startAt + i} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="brand-text-body break-words font-semibold">{stop.title}</p>
                {(stop.time || stop.place) && (
                  <p className="brand-text-small break-words text-brand-muted">
                    {[stop.time, stop.place].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {children}
    </BrandCard>
  )
}
