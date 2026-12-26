import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { StopNumber } from "./stop-pill"

export interface DayCardStop {
  id: string
  title: string
  /** Shown only when one was set. Never invented. */
  time?: string | null
  /** A line under the name, as the organiser typed it. */
  note?: string | null
  place?: string | null
  /** "added by maya", for people on the plan. */
  credit?: string | null
}

/**
 * One day of a trip, or the whole of a one-day event: an outlined card with
 * a tinted heading strip and its stops, numbered in order, ruled apart.
 * From the approved trip page (direction B's grouped day cards).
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
  /** The date across from the heading, e.g. "fri mar 12". */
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
    <section
      className={cn(
        "flex flex-col overflow-hidden rounded-[22px] border-2 border-brand-ink bg-white text-brand-ink shadow-[4px_4px_0_var(--brand-ink)]",
        className,
      )}
    >
      {(heading || detail) && (
        <Heading className="flex items-baseline justify-between gap-3 border-b-2 border-brand-ink bg-brand-tint px-3.5 py-2.5 font-display text-base font-bold leading-6">
          <span>{heading}</span>
          {detail && <span className="text-[13px] font-semibold text-brand-muted" style={{ fontFamily: "var(--brand-font-body)" }}>{detail}</span>}
        </Heading>
      )}
      {stops.length === 0 ? (
        <p className="px-3.5 py-3 text-sm text-brand-muted">{empty}</p>
      ) : (
        <ol className="flex flex-col px-3.5 py-1">
          {stops.map((stop, i) => {
            const note = [stop.place, stop.note].filter(Boolean).join(" · ")
            return (
              <li key={stop.id} className="flex items-start gap-2.5 border-t-[1.5px] border-brand-line py-2.5 first:border-t-0">
                <StopNumber number={startAt + i} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="as-typed min-w-0 break-words text-base font-semibold leading-6">{stop.title}</span>
                    {stop.time && (
                      <span className="shrink-0 whitespace-nowrap text-[13px] font-semibold leading-6 text-brand-muted">
                        {stop.time}
                      </span>
                    )}
                  </div>
                  {note && <span className="as-typed break-words text-sm leading-5 text-brand-muted">{note}</span>}
                  {stop.credit && <span className="as-typed break-words text-[13px] font-semibold leading-[18px] text-brand-muted">{stop.credit}</span>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {children}
    </section>
  )
}
