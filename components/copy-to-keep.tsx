"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { EmailStep } from "@/components/email-step"
import { Spinner } from "@/components/start/start-chrome"
import { createClient } from "@/lib/supabase/client"
import { continueAction } from "@/lib/save-steal"
import { stopCountText } from "@/lib/start-flow"
import { STEAL_OFF_MESSAGE } from "@/lib/who-sees"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

const COPY = {
  steal: { heading: "here’s your copy", left: "addresses and notes aren’t copied." },
  save: { heading: "here’s the plan to save", left: "" },
}

interface PlanShown {
  title: string
  place: string
  days: { day: number | null; stops: string[] }[]
  stopCount: number
}

/** What the page shows of a plan: the same names and area anyone with the address sees. */
async function fetchPlan(id: string): Promise<PlanShown | "steal-off" | null> {
  const supabase = createClient()
  const [{ data: plan }, { data: stops }] = await Promise.all([
    supabase.from("itineraries").select("title, location, show_on_discover, allow_link_steal").eq("id", id).eq("is_public", true).maybeSingle(),
    supabase.from("activities").select("title, day, order_index, start_time").eq("itinerary_id", id).order("day").order("order_index").order("start_time"),
  ])
  if (!plan) return null
  if (plan.allow_link_steal === false && plan.show_on_discover !== true) return "steal-off"
  const days: PlanShown["days"] = []
  for (const stop of stops ?? []) {
    const day = typeof stop.day === "number" ? stop.day : null
    const last = days.at(-1)
    if (last && last.day === day) last.stops.push(stop.title || "a stop")
    else days.push({ day, stops: [stop.title || "a stop"] })
  }
  return { title: plan.title || "untitled", place: plan.location || "", days, stopCount: stops?.length ?? 0 }
}

/**
 * Story 94: signed out, "steal" and "save" show the plan first. The email
 * and date of birth are asked for only once someone taps "keep it". Nothing
 * is made or stored before that, so leaving here leaves nothing behind.
 */
export function CopyToKeep({ id, next, backHref }: { id: string; next: string; backHref: string }) {
  const action = continueAction(next)
  const [plan, setPlan] = useState<PlanShown | "steal-off" | null | undefined>(undefined)
  const [keeping, setKeeping] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPlan(id)
      .catch(() => null)
      .then((found) => !cancelled && setPlan(found))
    return () => {
      cancelled = true
    }
  }, [id])

  if (plan === undefined) {
    return (
      <p role="status" className="flex items-center gap-3 font-display text-xl font-bold">
        <Spinner />
        opening it up…
      </p>
    )
  }

  if (plan === "steal-off" && action === "steal") {
    return (
      <div className="brand-card p-6">
        <h1 className="brand-heading text-2xl">that didn’t work</h1>
        <p role="alert" className="mt-2 text-brand-muted">
          {STEAL_OFF_MESSAGE}
        </p>
        <Link href={backHref} className="btn-brand-outline mt-5">
          back to the plan
        </Link>
      </div>
    )
  }

  // A plan that can't be shown here can still be asked for: the emailed link says what happened to it.
  if (keeping || plan === null || plan === "steal-off") return <EmailStep next={next} backHref={backHref} />

  const copy = COPY[action]
  return (
    <section aria-labelledby="copy-title" className="flex w-full flex-col gap-4 text-left">
      <h1 id="copy-title" className="font-display text-2xl font-bold leading-7">
        {copy.heading}
      </h1>
      <div className="overflow-hidden rounded-3xl border-2 border-brand-ink bg-white">
        <div className="bg-brand px-5 py-4 text-brand-ink">
          <p className="as-typed font-display text-2xl font-bold leading-7 [overflow-wrap:anywhere]">{plan.title}</p>
          <p className="mt-1 text-sm font-semibold leading-5">
            {plan.place && <span className="as-typed">{plan.place} · </span>}
            {stopCountText(plan.stopCount)}
          </p>
        </div>
        {plan.days.length > 0 && (
          <div className="flex flex-col gap-3 px-5 py-4">
            {plan.days.map((day, i) => (
              <div key={i}>
                {day.day !== null && <h2 className="text-[13px] font-bold leading-[18px] text-brand-muted">day {day.day}</h2>}
                <ul className="flex flex-col">
                  {day.stops.map((stop, j) => (
                    <li key={j} className="as-typed py-1 text-[15px] font-semibold leading-[22px] [overflow-wrap:anywhere]">
                      {stop}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-[13px] leading-[18px] text-brand-muted">it isn’t saved yet. {copy.left}</p>
      <button type="button" onClick={() => setKeeping(true)} className={`bg-brand flex min-h-14 w-full items-center justify-center rounded-full border-0 px-5 font-display text-lg font-bold text-brand-ink ${FOCUS}`}>
        keep it
      </button>
      <Link href={backHref} className={`self-center py-2 text-sm font-bold text-brand-ink underline ${FOCUS}`}>
        back to the plan
      </Link>
    </section>
  )
}
