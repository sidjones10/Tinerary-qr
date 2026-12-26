"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Skeleton, StopRow } from "@/components/start/plan-editor"
import { BackLink, Spinner, Wordmark } from "@/components/start/start-chrome"
import { StartClose } from "@/components/start/start-close"
import { SuggestedStops } from "@/components/start/suggested-stops"
import { COHOST_COPY } from "@/lib/cohosts"
import { CohostEndedError, openStops, saveStops, tripChanges, type CohostPlan } from "@/lib/draft-store"
import { honestFailureText } from "@/lib/send-link"
import {
  addStop,
  dayDateIso,
  dayDateText,
  deleteStop,
  editStop,
  movedText,
  moveStopToDay,
  shiftStop,
  stopAfterEnter,
  stopCountText,
  type PlanDay,
} from "@/lib/start-flow"
import { createClient } from "@/lib/supabase/client"
import { tripPath } from "@/lib/trip-link"
import { detailLine } from "@/lib/who-sees"
import { useAuth } from "@/providers/auth-provider"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

/**
 * Story 118: a co-host edits a plan's stops, and only its stops. The title and
 * dates are shown, not offered; who can see it, the cover and deleting the
 * plan aren't here. Only stops changed here are written, so two people editing
 * at once keep each other's work, and the last save wins on a stop both changed.
 */
export function StopsEditor() {
  const planId = useSearchParams()?.get("plan") || ""
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [plan, setPlan] = useState<CohostPlan | null>(null)
  const [days, setDays] = useState<PlanDay[]>([])
  const [missing, setMissing] = useState(false)
  const [edited, setEdited] = useState(false)
  const [openStop, setOpenStop] = useState<string | null>(null)
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const focusStop = useRef<string | null>(null)
  const untouched = useRef(true)
  untouched.current = !edited && !saving

  const load = useCallback(
    async (quiet: boolean) => {
      if (!user) return
      try {
        const opened = await openStops(createClient(), user.id, planId)
        // Typed while the read was on its way: what is on the screen stays.
        if (quiet && !untouched.current) return
        if (!opened) return setMissing(true)
        setPlan(opened)
        setDays(opened.draft.days)
      } catch {
        if (!quiet) setMissing(true)
      }
    },
    // The person, not the session object: a token refresh is not a new visit.
    [user?.id, planId], // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      router.replace(`/auth?redirectTo=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      return
    }
    load(false)
  }, [authLoading, user?.id, load]) // eslint-disable-line react-hooks/exhaustive-deps

  // Back on the page with nothing typed: show what the others saved meanwhile.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && untouched.current) load(true)
    }
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [load])

  // A stop that was just added gets the cursor.
  useEffect(() => {
    if (!focusStop.current) return
    document.getElementById(`stop-name-${focusStop.current}`)?.focus()
    focusStop.current = null
  })

  const update = (next: PlanDay[], note = "") => {
    setDays(next)
    setMessage(note)
    setError("")
    setEdited(true)
  }

  const save = async () => {
    if (!plan || !user || saving) return
    setSaving(true)
    setError("")
    try {
      const changes = tripChanges({ ...plan.draft, days }, plan.stopIds, {
        makePublic: false,
        tripTimeZone: plan.timeZone,
        before: { draft: plan.draft, order: plan.order },
      })
      await saveStops(createClient(), user.id, plan.source.mode === "trip" ? plan.source.id : planId, changes)
      setEdited(false)
      router.push(backHref)
    } catch (e) {
      setError(e instanceof CohostEndedError ? COHOST_COPY.ended : honestFailureText())
      setSaving(false)
    }
  }

  const slug = plan?.source.mode === "trip" ? plan.source.slug : null
  const backHref = slug ? tripPath({ id: planId, slug }) : `/event/${planId}`

  if (missing) {
    return (
      <div className="brand-page flex min-h-screen flex-col px-5 pb-10 pt-3 md:px-[5%] md:pt-6">
        <div className="mx-auto flex min-h-[44px] w-full max-w-[1120px] items-center">
          <Wordmark />
        </div>
        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center gap-3 py-10">
          <h1 className="font-display text-[32px] font-bold leading-[37px] tracking-[-0.02em]">you can’t edit this one</h1>
          <p className="text-[15px] leading-[22px] text-brand-muted">only its owner and co-hosts can change the stops. ask the person who made it.</p>
          <Link href={`/event/${encodeURIComponent(planId)}`} className={`bg-brand mt-3 flex h-14 items-center justify-center rounded-full font-display text-lg font-bold text-brand-ink no-underline ${FOCUS}`}>
            see the plan
          </Link>
        </main>
      </div>
    )
  }

  const draft = plan?.draft ?? null
  const isTrip = draft?.kind === "trip"
  const listed = !!draft && !plan!.isPrivate && draft.visibility === "public"
  const addressLine = detailLine("address", { listed, shownToEveryone: draft?.showAddresses === true })
  const noteLine = detailLine("note", { listed, shownToEveryone: draft?.showNotes === true })
  // Their own stops, and ones added just now, can be deleted.
  const theirs = (id: string) => !plan!.stopIds.includes(id) || plan!.mine.includes(id)
  const dates = draft?.date ? (isTrip && days.length > 1 ? `${dayDateText(draft.date)} to ${dayDateText(dayDateIso(draft, days.length - 1))}` : dayDateText(draft.date)) : "no date yet"

  const dayStops = (day: PlanDay, dayIndex: number) => (
    <>
      {day.stops.length === 0 ? (
        <p className="rounded-[18px] border-[1.5px] border-dashed border-[var(--brand-field)] px-4 py-4 text-center text-sm leading-5 text-brand-muted">
          {isTrip ? `nothing on day ${dayIndex + 1} yet` : "no stops yet"}
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
          {day.stops.map((stop, index) => (
            <StopRow
              key={stop.id}
              stop={stop}
              number={index + 1}
              label={isTrip ? `day ${dayIndex + 1} stop ${index + 1}` : `stop ${index + 1}`}
              open={openStop === stop.id}
              first={index === 0}
              last={index === day.stops.length - 1}
              dayDate={dayDateIso(draft!, dayIndex)}
              days={isTrip && days.length > 1 ? days : null}
              dayId={day.id}
              onToggle={() => setOpenStop(openStop === stop.id ? null : stop.id)}
              onEdit={(patch) => update(editStop(days, stop.id, patch))}
              onEnter={() => {
                const next = stopAfterEnter(days, stop.id)
                focusStop.current = next.focusId
                if (next.days !== days) update(next.days)
                else if (next.focusId) document.getElementById(`stop-name-${next.focusId}`)?.focus()
              }}
              onShift={(by) => update(shiftStop(days, stop.id, by))}
              onDelete={theirs(stop.id) ? () => update(deleteStop(days, stop.id)) : undefined}
              onMove={(dayId, dayNumber) => update(moveStopToDay(days, stop.id, dayId), movedText(stop, dayNumber))}
              hidesAddresses={listed && draft!.showAddresses !== true}
              addressLine={addressLine}
              noteLine={noteLine}
            />
          ))}
        </ol>
      )}
      <button
        type="button"
        aria-label={isTrip ? `add a stop to day ${dayIndex + 1}` : undefined}
        onClick={() => {
          const added = addStop(days, day.id)
          focusStop.current = added.stopId
          update(added.days)
        }}
        className={`flex min-h-12 w-full items-center justify-center rounded-[14px] border-[1.5px] border-dashed border-[var(--brand-field)] bg-white text-[15px] font-semibold text-brand-ink ${FOCUS}`}
      >
        + add a stop
      </button>
    </>
  )

  return (
    <div className="brand-page min-h-screen md:px-[5%] md:pb-10 md:pt-6">
      <div className="mx-auto flex max-w-[720px] flex-col md:gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 md:px-0 md:pt-0">
          <BackLink href={backHref}>back to the plan</BackLink>
          <span className="flex items-center gap-1">
            <span className="text-[13px] font-semibold text-brand-muted">editing stops</span>
            <StartClose hasUnsavedChanges={edited} editing />
          </span>
        </div>
        {!draft ? (
          <Skeleton label="opening it up…" />
        ) : (
          <main className="flex flex-col gap-5 pb-8">
            <div className="bg-brand-soft mx-5 mt-2 flex flex-col gap-1 rounded-3xl p-[18px] md:mx-0 md:mt-0 md:rounded-[28px] md:px-6 md:py-[22px]">
              <h1 className="as-typed break-words font-display text-[26px] font-bold leading-8 tracking-[-0.01em] md:text-[34px] md:leading-10">{draft.title}</h1>
              <p className="text-sm font-semibold leading-5">{dates}</p>
              <p className="text-[13px] leading-[18px]">{COHOST_COPY.editor}</p>
            </div>
            <div className="flex flex-col gap-6 px-5 md:px-0">
              {message && (
                <p role="status" className="rounded-xl bg-brand-tint px-3.5 py-2.5 text-sm font-semibold leading-5">
                  {message}
                </p>
              )}
              {days.map((day, dayIndex) => (
                <section key={day.id} aria-label={isTrip ? `day ${dayIndex + 1}` : "stops"} className="flex min-w-0 flex-col gap-2.5">
                  {isTrip && (
                    <div className="flex min-h-[32px] flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="rounded-full bg-brand-ink px-3 font-display text-[15px] font-bold leading-7 text-white">day {dayIndex + 1}</h2>
                        <span className="text-[13px] font-semibold text-brand-muted">{dayDateText(dayDateIso(draft, dayIndex))}</span>
                      </div>
                      <span className="text-[13px] font-semibold text-brand-muted">{stopCountText(day.stops.length)}</span>
                    </div>
                  )}
                  {dayStops(day, dayIndex)}
                </section>
              ))}
              <SuggestedStops draft={{ ...draft, days }} planId={planId} onAdd={(next) => update(next)} />
              <div className="flex flex-col gap-2.5 border-t border-brand-line pt-[18px]">
                <button
                  type="button"
                  disabled={!edited || saving}
                  onClick={save}
                  className={`flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-full border-0 px-4 font-display text-xl font-bold text-brand-ink disabled:cursor-default ${FOCUS} ${
                    edited ? "bg-brand hover:brightness-95" : "bg-[var(--brand-disabled)] opacity-40"
                  }`}
                >
                  {saving ? (
                    <>
                      <Spinner size={20} />
                      saving…
                    </>
                  ) : (
                    "save changes"
                  )}
                </button>
                {error ? (
                  <p role="alert" className="text-center text-sm font-semibold leading-5">
                    {error}
                  </p>
                ) : (
                  <p className="text-center text-[13px] leading-[18px] text-brand-muted">everyone on the plan sees the changes as soon as you save.</p>
                )}
              </div>
            </div>
          </main>
        )}
      </div>
    </div>
  )
}
