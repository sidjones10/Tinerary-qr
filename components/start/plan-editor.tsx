"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/providers/auth-provider"
import { createItinerary } from "@/lib/itinerary-service"
import { canonicalTripUrl } from "@/lib/trip-share"
import { logGrowthEvent } from "@/lib/growth"
import {
  canSend,
  clearDraft,
  draftFromStarter,
  loadDraft,
  moveStop,
  namedStops,
  newStopId,
  parseKind,
  pickHref,
  saveDraft,
  stopCountText,
  storedKind,
  type PlanDraft,
} from "@/lib/start-flow"
import { formatTripDates } from "@/lib/trip-dates"
import { StartClose } from "@/components/start/start-close"
import { BackLink, Spinner, Wordmark } from "@/components/start/start-chrome"

type Phase = "idle" | "sending" | "sent"

const STOP_BUTTON =
  "flex h-11 w-11 flex-none flex-col items-center justify-center gap-px rounded-xl border-[1.5px] border-brand-line bg-white p-0 text-[11px] font-semibold leading-3 text-brand-ink disabled:cursor-default disabled:opacity-40 md:w-auto md:flex-row md:gap-1.5 md:px-3.5 md:text-sm"

function StopIcon({ d }: { d: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

/**
 * Step 3 of 3: the editable plan. The draft lives in this browser until it is
 * sent, so making an account on the way does not lose it.
 */
export function PlanEditor() {
  const params = useSearchParams()
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const kindParam = parseKind(params?.get("type"))
  const starterSlug = params?.get("starter") || null
  const sendOnArrival = params?.get("send") === "1"

  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const [link, setLink] = useState("")
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  const [dateFocused, setDateFocused] = useState(false)
  const autoSent = useRef(false)
  // True once the plan holds work that has not been sent: edits made here, or
  // an earlier unsent plan picked back up.
  const [edited, setEdited] = useState(false)

  // Build the draft once: resume the saved one when it matches, otherwise
  // start from the chosen starter (or from scratch).
  useEffect(() => {
    let cancelled = false
    const saved = loadDraft()
    if (saved && (sendOnArrival || (saved.starter === starterSlug && saved.kind === kindParam))) {
      setDraft(saved)
      setEdited(true)
      return
    }
    if (!starterSlug) {
      setDraft(draftFromStarter(kindParam, null))
      return
    }
    createClient()
      .from("plan_starters")
      .select("slug, name, description, default_stops")
      .eq("slug", starterSlug)
      .eq("is_active", true)
      .maybeSingle()
      .then(({ data }: { data: any }) => {
        if (cancelled) return
        setDraft(
          draftFromStarter(
            kindParam,
            data ? { slug: data.slug, name: data.name, description: data.description, stops: data.default_stops ?? [] } : null,
          ),
        )
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const update = useCallback((patch: Partial<PlanDraft>) => {
    setDraft((current) => {
      if (!current) return current
      const next = { ...current, ...patch }
      saveDraft(next)
      return next
    })
    setPhase((p) => (p === "sent" ? "idle" : p))
    setError("")
    setEdited(true)
  }, [])

  const copy = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      return true
    } catch {
      setCopied(false)
      return false
    }
  }, [])

  const send = useCallback(async () => {
    if (!draft || phase === "sending" || !canSend(draft)) return
    if (link) {
      // Already made: sending again just copies the same link.
      await copy(link)
      setPhase("sent")
      return
    }
    saveDraft(draft)
    if (!user) {
      const back = `/start/plan?type=${draft.kind}&send=1`
      router.push(`/auth?tab=signup&redirectTo=${encodeURIComponent(back)}`)
      return
    }
    setPhase("sending")
    setError("")
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
    // No date picked means none is stored: the trip page says "no date yet".
    const startDate = hasDate ? draft.date : undefined
    const result = await createItinerary(user.id, {
      title: draft.title.trim(),
      location: draft.place.trim(),
      startDate,
      endDate: startDate,
      kind: storedKind(draft.kind),
      type: storedKind(draft.kind),
      isPublic: true,
      activities: namedStops(draft.stops).map((title) => ({ title }) as any),
    })
    if (!result.success || !result.itinerary) {
      setPhase("idle")
      setError(result.error || "that didn’t send. try again.")
      return
    }
    const url = canonicalTripUrl(result.itinerary.id, window.location.origin, result.itinerary.slug)
    setLink(url)
    clearDraft()
    setEdited(false)
    logGrowthEvent("share_tapped", result.itinerary.id)
    await copy(url)
    setPhase("sent")
  }, [copy, draft, link, phase, router, user])

  // Back from making an account: finish the send that was started.
  useEffect(() => {
    if (!sendOnArrival || autoSent.current || authLoading || !user || !draft) return
    autoSent.current = true
    send()
  }, [sendOnArrival, authLoading, user, draft, send])

  if (!draft) {
    return (
      <div className="brand-page flex min-h-screen items-center justify-center gap-2.5 text-[15px] font-semibold" role="status">
        <Spinner />
        loading your plan…
      </div>
    )
  }

  const unsaved = edited && phase !== "sent"
  const stops = draft.stops
  const noStops = stops.length === 0
  const sendable = canSend(draft)
  const noun = draft.kind === "trip" ? "trip" : "event"
  const dateText = draft.date ? formatTripDates(draft.date, draft.date) : ""

  const sendButton = noStops ? (
    <>
      <button type="button" disabled className="h-[60px] w-full rounded-full border-0 bg-[var(--brand-disabled)] font-display text-xl font-bold text-brand-ink opacity-40">
        send the link
      </button>
      <p className="text-center text-[13px] leading-[18px] text-brand-muted">add at least one stop to send it.</p>
    </>
  ) : (
    <>
      <button
        type="button"
        onClick={send}
        disabled={!sendable}
        aria-live="polite"
        className="bg-brand flex h-[60px] w-full items-center justify-center gap-2.5 rounded-full border-0 font-display text-xl font-bold text-brand-ink hover:brightness-95 disabled:cursor-default disabled:bg-none disabled:opacity-40"
      >
        {phase === "idle" && (
          <>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
            </svg>
            send the link
          </>
        )}
        {phase === "sending" && (
          <>
            <Spinner size={20} />
            making your link…
          </>
        )}
        {phase === "sent" && (
          <>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            {copied ? "link copied" : "link ready"}
          </>
        )}
      </button>
      {error ? (
        <p role="alert" className="text-center text-[13px] font-semibold leading-[18px] text-brand-ink">
          {error}
        </p>
      ) : link ? (
        <p className="break-all text-center text-[13px] leading-[18px] text-brand-muted">
          <Link href={link.replace(/^https?:\/\/[^/]+/, "")} className="font-semibold text-brand-ink underline underline-offset-[3px]">
            {link.replace(/^https?:\/\//, "")}
          </Link>
        </p>
      ) : !sendable ? (
        <p className="text-center text-[13px] leading-[18px] text-brand-muted">
          give it a title and name at least one stop to send it.
        </p>
      ) : (
        <p className="text-center text-[13px] leading-[18px] text-brand-muted">
          you get one link to drop in the group chat.
          {!authLoading && !user && " you’ll make a free account first."}
        </p>
      )}
    </>
  )

  return (
    <div className="brand-page min-h-screen md:px-[5%] md:pb-10 md:pt-6">
      <div className="mx-auto flex max-w-[1120px] flex-col md:gap-4">
        <div className="hidden min-h-[44px] flex-wrap items-center justify-between gap-2 md:flex">
          <Wordmark />
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold text-brand-muted">step 3 of 3</span>
            <StartClose hasUnsavedChanges={unsaved} />
          </span>
        </div>
        <div className="flex items-center justify-between px-5 pt-3 md:px-0 md:pt-0">
          <BackLink href={pickHref(draft.kind)}>starters</BackLink>
          <span className="flex items-center gap-1 md:hidden">
            <span className="text-[13px] font-semibold text-brand-muted">step 3 of 3</span>
            <StartClose hasUnsavedChanges={unsaved} />
          </span>
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap md:items-start md:gap-8">
          <div className="flex min-w-0 flex-col md:flex-[999_1_560px] md:gap-5">
            <div className="bg-brand-soft mx-5 mt-2 flex flex-col gap-1.5 rounded-3xl p-[18px] md:mx-0 md:mt-0 md:rounded-[28px] md:px-6 md:py-[22px]">
              <label htmlFor="plan-title" className="text-[13px] font-semibold leading-[18px] md:text-sm md:leading-5">
                title
              </label>
              <input
                id="plan-title"
                type="text"
                value={draft.title}
                maxLength={120}
                onChange={(e) => update({ title: e.target.value })}
                className="h-11 w-full rounded-none border-0 border-b-2 border-brand-ink bg-transparent p-0 font-display text-[26px] font-bold tracking-[-0.01em] text-brand-ink focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink md:h-14 md:text-[38px] md:tracking-[-0.02em]"
              />
            </div>

            <div className="flex flex-col gap-3 px-5 pt-[18px] md:flex-row md:flex-wrap md:gap-4 md:px-0 md:pt-0">
              <div className="flex flex-col gap-1.5 md:flex-[1_1_220px]">
                <label htmlFor="plan-date" className="flex items-center gap-1.5 text-sm font-semibold leading-5">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3.5" y="5" width="17" height="15" rx="3" />
                    <path d="M3.5 10h17M8 3v4M16 3v4" />
                  </svg>
                  date
                </label>
                {/* Reads "add a date" until touched, then becomes the native date picker. */}
                <input
                  id="plan-date"
                  type={dateFocused || draft.date ? "date" : "text"}
                  placeholder="add a date"
                  value={draft.date}
                  onFocus={() => setDateFocused(true)}
                  onBlur={() => setDateFocused(false)}
                  onChange={(e) => update({ date: e.target.value })}
                  className="brand-field"
                />
              </div>
              <div className="flex flex-col gap-1.5 md:flex-[1_1_220px]">
                <label htmlFor="plan-place" className="flex items-center gap-1.5 text-sm font-semibold leading-5">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
                    <circle cx="12" cy="10" r="2.5" />
                  </svg>
                  place
                </label>
                <input
                  id="plan-place"
                  type="text"
                  placeholder="add a place"
                  value={draft.place}
                  maxLength={120}
                  onChange={(e) => update({ place: e.target.value })}
                  className="brand-field"
                />
              </div>
            </div>

            <div className="mx-5 mb-3 mt-6 flex items-baseline justify-between md:mx-0 md:mb-0 md:mt-2">
              <h2 className="font-display text-[22px] font-bold leading-7 md:text-[26px] md:leading-8">the {noun}</h2>
              <span className="text-[13px] font-semibold text-brand-muted md:text-sm">{stopCountText(stops.length)}</span>
            </div>

            {noStops ? (
              <div className="mx-5 flex flex-col items-center gap-1.5 rounded-[18px] border-[1.5px] border-dashed border-[var(--brand-field)] px-5 py-6 text-center md:mx-0">
                <p className="font-display text-lg font-bold leading-6">no stops yet</p>
                <p className="mb-2 text-sm leading-5 text-brand-muted">add the first one, like “dinner”.</p>
                <button
                  type="button"
                  onClick={() => update({ stops: [{ id: newStopId(), name: "" }] })}
                  className="flex h-12 items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-[22px] text-[15px] font-semibold text-brand-ink"
                >
                  <PlusIcon />
                  add the first stop
                </button>
              </div>
            ) : (
              <>
                <ol className="m-0 flex list-none flex-col gap-2.5 px-5 md:px-0">
                  {stops.map((stop, index) => (
                    <li
                      key={stop.id}
                      className="flex items-center gap-1.5 rounded-[18px] border-[1.5px] border-brand-line p-2 md:flex-wrap md:gap-2.5 md:p-3"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand-ink text-[13px] font-bold text-white md:h-[30px] md:w-[30px] md:text-sm"
                      >
                        {index + 1}
                      </span>
                      <input
                        type="text"
                        aria-label={`stop ${index + 1} name`}
                        placeholder="name this stop"
                        value={stop.name}
                        maxLength={120}
                        onChange={(e) =>
                          update({ stops: stops.map((s) => (s.id === stop.id ? { ...s, name: e.target.value } : s)) })
                        }
                        className="h-11 min-w-0 flex-1 rounded-xl border-[1.5px] border-transparent bg-brand-tint px-2.5 text-base font-semibold text-brand-ink placeholder:text-brand-muted focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink md:flex-[1_1_200px] md:px-3 md:text-[17px]"
                      />
                      <div className="flex flex-none gap-1 md:gap-2">
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={`move stop ${index + 1} up`}
                          onClick={() => update({ stops: moveStop(stops, index, -1) })}
                          className={STOP_BUTTON}
                        >
                          <StopIcon d="M12 19V5M6 11l6-6 6 6" />
                          up
                        </button>
                        <button
                          type="button"
                          disabled={index === stops.length - 1}
                          aria-label={`move stop ${index + 1} down`}
                          onClick={() => update({ stops: moveStop(stops, index, 1) })}
                          className={STOP_BUTTON}
                        >
                          <StopIcon d="M12 5v14M6 13l6 6 6-6" />
                          down
                        </button>
                        <button
                          type="button"
                          aria-label={`delete stop ${index + 1}`}
                          onClick={() => update({ stops: stops.filter((s) => s.id !== stop.id) })}
                          className={STOP_BUTTON}
                        >
                          <StopIcon d="M6 6l12 12M18 6L6 18" />
                          delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="px-5 pt-2.5 md:px-0 md:pt-0">
                  <button
                    type="button"
                    onClick={() => update({ stops: [...stops, { id: newStopId(), name: "" }] })}
                    className="flex h-12 w-full items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--brand-field)] bg-white text-[15px] font-semibold text-brand-ink"
                  >
                    <PlusIcon />
                    add a stop
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Mobile: a footer under the plan. Desktop: the "ready when you are" card beside it. */}
          <aside className="mt-6 flex flex-col gap-2.5 border-t border-brand-line px-5 pb-6 pt-[18px] md:mt-0 md:flex-[1_1_300px] md:gap-3.5 md:rounded-[28px] md:border-2 md:border-brand-ink md:p-6">
            <div className="hidden md:block">
              <p className="font-display text-[22px] font-bold leading-7">ready when you are</p>
              <p className="mt-1 text-[15px] leading-[22px] text-brand-muted">
                {stopCountText(stops.length)} · {dateText || "no date yet"} · {draft.place.trim() || "no place yet"}
              </p>
            </div>
            {sendButton}
          </aside>
        </div>
      </div>
    </div>
  )
}
