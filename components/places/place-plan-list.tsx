import Link from "next/link"
import type { IndexCandidate } from "@/lib/seo"
import { stopArea } from "@/lib/stop-address"
import { tripPath } from "@/lib/trip-link"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * Story 105: the plans on a place page, as server HTML. Public fields only:
 * the title, the area and the first stops, as discover shows them.
 */
export function PlacePlanList({ plans }: { plans: IndexCandidate[] }) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {plans.map((plan) => {
        const area = stopArea(plan.location)
        const stops = (plan.firstStops ?? []).map((s) => s.trim()).filter(Boolean)
        return (
          <li key={plan.id} className="flex">
            <Link
              href={tripPath(plan)}
              className="flex w-full flex-col overflow-hidden rounded-[22px] border-2 border-brand-ink bg-white text-brand-ink no-underline shadow-[3px_3px_0_var(--brand-ink)] hover:bg-brand-tint"
            >
              {plan.imageUrl ? (
                <div className="aspect-[4/3] w-full overflow-hidden border-b-2 border-brand-ink bg-brand-tint">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={plan.imageUrl}
                    alt={area ? `${plan.title}, in ${area}` : plan.title}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div aria-hidden="true" className="bg-brand h-3 w-full border-b-2 border-brand-ink" />
              )}
              <div className="flex flex-1 flex-col gap-1.5 px-4 py-3.5">
                <span className="text-[13px] font-semibold">
                  {plan.kind} · {plural(plan.stopCount, "stop")}
                </span>
                <h2 className="as-typed break-words font-display text-xl font-bold leading-6">{plan.title}</h2>
                {area && <p className="as-typed m-0 text-sm font-semibold leading-5">{area}</p>}
                {stops.length > 0 && <p className="as-typed m-0 text-sm leading-5 text-brand-muted">{stops.join(", ")}</p>}
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
