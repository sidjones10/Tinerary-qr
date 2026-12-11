"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { parseKind, planHref, type Starter } from "@/lib/start-flow"
import { STARTER_COLUMNS, starterButtonName, starterCountText, starterKindValue, startersHeading, startersOfKind, toStarter } from "@/lib/starters"
import { BackLink, Spinner, Wordmark } from "@/components/start/start-chrome"
import { StartClose } from "@/components/start/start-close"

type Phase = "loading" | "ready" | "error"

/** Step 2 of 3: pick a starter. They come from the plan_starters table, and only those of the chosen type are shown. */
export function StarterPicker() {
  const kind = parseKind(useSearchParams()?.get("type"))
  const [phase, setPhase] = useState<Phase>("loading")
  const [starters, setStarters] = useState<Starter[]>([])
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .from("plan_starters")
      .select(STARTER_COLUMNS)
      .eq("is_active", true)
      .eq("kind", starterKindValue(kind))
      .order("sort_order", { ascending: true })
      .then(({ data, error }: { data: any[] | null; error: unknown }) => {
        if (cancelled) return
        if (error || !data) {
          setPhase("error")
          return
        }
        setStarters(startersOfKind(data.map(toStarter), kind))
        setPhase("ready")
      })
    return () => {
      cancelled = true
    }
  }, [kind])

  // "use this" is pinned to the bottom of the window; the page ends with a
  // spacer of the bar's height so the last card is never under it.
  const barRef = useRef<HTMLElement>(null)
  const [barHeight, setBarHeight] = useState(120)
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const measure = () => setBarHeight(bar.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  const pickedStarter = starters.find((s) => s.slug === picked) ?? null
  const loading = phase === "loading"

  return (
    <div className="brand-page min-h-screen md:px-[5%] md:pb-10 md:pt-6">
      <div className="mx-auto flex max-w-[1120px] flex-col">
        <div className="hidden min-h-[44px] flex-wrap items-center justify-between gap-2 md:flex">
          <Wordmark />
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold text-brand-muted">step 2 of 3</span>
            <StartClose />
          </span>
        </div>

        <header className="flex flex-col gap-2 px-5 pb-[18px] pt-5 md:items-start md:gap-1.5 md:px-0 md:pb-7 md:pt-6">
          <div className="flex items-center justify-between md:block">
            <BackLink href="/start">back</BackLink>
            <span className="flex items-center gap-1 md:hidden">
              <span className="text-[13px] font-semibold text-brand-muted">step 2 of 3</span>
              <StartClose />
            </span>
          </div>
          <h1 className="brand-heading text-[32px] leading-[37px] md:text-[2.75rem] md:leading-[1.15]">pick a starter</h1>
          <p className="text-[15px] leading-[22px] text-brand-muted md:text-[17px] md:leading-[26px]">
            {startersHeading(kind, phase === "ready" ? starters.length : null)}
          </p>
        </header>

        {loading && (
          <>
            <div role="status" className="flex items-center gap-2.5 px-5 pb-3.5 text-[15px] font-semibold md:px-0 md:pb-4 md:text-base">
              <Spinner />
              loading starters…
            </div>
            <div aria-hidden="true" className="grid grid-cols-2 gap-x-3.5 gap-y-4 px-5 md:grid-cols-3 md:gap-6 md:px-0">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="flex h-[272px] animate-pulse flex-col overflow-hidden rounded-[22px] border-2 border-brand-line md:h-[268px] md:rounded-3xl"
                >
                  <div className="h-[94px] bg-[var(--brand-disabled)] md:h-[110px]" />
                  <div className="flex flex-col gap-2.5 p-3 md:p-4">
                    <div className="h-3 rounded-md bg-[var(--brand-disabled)]" />
                    <div className="h-3 w-[70%] rounded-md bg-[var(--brand-disabled)]" />
                    <div className="mt-3 h-[26px] w-[80%] rounded-full bg-brand-tint" />
                    <div className="h-[26px] w-[64%] rounded-full bg-brand-tint" />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {phase === "error" && (
          <div role="alert" className="mx-5 rounded-[18px] border-[1.5px] border-dashed border-[var(--brand-field)] px-5 py-6 text-center md:mx-0">
            <p className="font-display text-lg font-bold">starters didn’t load</p>
            <p className="mt-1 text-sm text-brand-muted">
              you can still{" "}
              <Link href={planHref(kind)} className="font-semibold text-brand-ink underline underline-offset-[3px]">
                start from scratch
              </Link>
              .
            </p>
          </div>
        )}

        {phase === "ready" && starters.length === 0 && (
          <div className="mx-5 rounded-[18px] border-[1.5px] border-dashed border-[var(--brand-field)] px-5 py-6 text-center md:mx-0">
            <p className="font-display text-lg font-bold">nothing ready-made here yet</p>
            <p className="mt-1 text-sm text-brand-muted">start from scratch and add your own stops.</p>
          </div>
        )}

        {phase === "ready" && starters.length > 0 && (
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-4 px-5 md:grid-cols-3 md:gap-6 md:px-0">
            {starters.map((starter) => {
              const selected = starter.slug === picked
              return (
                <button
                  key={starter.slug}
                  type="button"
                  aria-pressed={selected}
                  aria-label={starterButtonName(starter)}
                  aria-describedby={`starter-${starter.slug}`}
                  onClick={() => setPicked(selected ? null : starter.slug)}
                  className="flex min-h-[272px] appearance-none flex-col overflow-hidden rounded-[22px] border-2 border-brand-ink bg-white p-0 text-left text-brand-ink transition-shadow duration-150 md:min-h-[268px] md:rounded-3xl"
                  style={{
                    boxShadow: selected
                      ? "0 0 0 3px var(--brand-ink), 7px 7px 0 3px var(--brand-pink)"
                      : "4px 4px 0 var(--brand-ink)",
                  }}
                >
                  <span
                    className={`flex min-h-[94px] flex-col justify-between gap-2 px-3 py-2.5 md:min-h-[110px] md:px-4 md:py-3.5 ${selected ? "bg-brand" : "bg-brand-soft"}`}
                  >
                    {selected ? (
                      <span className="inline-flex h-6 items-center gap-1 self-start rounded-full bg-white pl-1.5 pr-[9px] text-xs font-bold md:h-7 md:text-[13px]">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                        selected
                      </span>
                    ) : (
                      <span className="inline-flex h-6 items-center text-xs font-semibold text-brand-muted md:h-7 md:text-[13px]">
                        {starterCountText(starter)}
                      </span>
                    )}
                    <span className="font-display text-lg font-bold leading-[21px] md:text-[22px] md:leading-[26px]">
                      {starter.name}
                    </span>
                  </span>
                  <span id={`starter-${starter.slug}`} className="flex flex-grow flex-col gap-2.5 p-3 md:p-4">
                    <span className="text-[13px] leading-[18px] text-brand-muted md:text-[15px] md:leading-[22px]">
                      {starter.description}
                    </span>
                    {(starter.days?.length ?? 1) > 1 ? (
                      <span className="mt-auto flex flex-col gap-1.5">
                        {starter.days!.map((day, index) => (
                          <span key={index} className="flex flex-col gap-0.5 text-xs leading-[17px] md:text-[13px] md:leading-[19px]">
                            <span className="font-bold">day {index + 1}</span>
                            <span className="text-brand-muted">{day.join(" · ")}</span>
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="mt-auto flex flex-col items-start gap-1">
                        {starter.stops.map((stop, index) => (
                          <span
                            key={`${stop}-${index}`}
                            className="inline-flex min-h-[26px] items-center gap-1.5 rounded-full bg-brand-tint pl-1 pr-2.5 text-xs font-semibold"
                          >
                            <span className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brand-ink text-[11px] font-bold text-white">
                              {index + 1}
                            </span>
                            {stop}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {phase !== "loading" && (
          <Link
            href={planHref(kind)}
            className="mt-4 flex min-h-[44px] items-center justify-center self-center px-3 text-[15px] font-semibold text-brand-ink underline underline-offset-[3px] md:mt-6 md:text-base"
          >
            start from scratch
          </Link>
        )}

        <div aria-hidden="true" style={{ height: barHeight }} />
      </div>

      <footer
        ref={barRef}
        className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-brand-ink bg-white px-5 pt-3 md:px-[5%] md:pt-4"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-[1120px] flex-col gap-2 md:flex-row md:items-center md:justify-between md:pb-1">
          {pickedStarter ? (
            <>
              <p className="text-sm leading-5 text-brand-muted md:text-base" aria-live="polite">
                picked: <strong className="text-brand-ink">{pickedStarter.name}</strong>
              </p>
              <Link
                href={planHref(kind, pickedStarter.slug)}
                className="bg-brand flex h-14 items-center justify-center rounded-full font-display text-lg font-bold text-brand-ink no-underline hover:brightness-95 md:min-w-[260px] md:px-10"
              >
                use this
              </Link>
            </>
          ) : (
            <>
              <p className="text-sm leading-5 text-brand-muted md:text-base" aria-live="polite">
                {loading ? "hang on, almost there." : "nothing picked yet. tap a card."}
              </p>
              <button
                type="button"
                disabled
                className="h-14 rounded-full border-0 bg-[var(--brand-disabled)] font-display text-lg font-bold text-brand-muted md:min-w-[260px] md:px-10"
              >
                use this
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  )
}
