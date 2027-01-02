"use client"

import { saveHref } from "@/lib/save-steal"
import { ADDRESS_SWITCH_OFF, canSteal, NOTE_SWITCH_OFF, STEAL_SWITCH_LABEL, STEAL_SWITCH_OFF, STEAL_SWITCH_ON } from "@/lib/who-sees"
import { coverHref } from "@/lib/cover-media"
import { editHref } from "@/lib/start-flow"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { Bookmark, Calendar, Check, CircleHelp, Copy, Link2, Loader2, MapPin, Pencil, Printer, UserPlus, X, Image as ImageIcon } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { DayCard, TypeLabel } from "@/components/brand"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { useShareToken } from "@/lib/share-link"
import { sharePass } from "@/lib/share-pass"
import { daysUntil } from "@/lib/trip-dates"
import { publicOrigin, tripShareUrl, tripUrl } from "@/lib/trip-link"
import { stealHref } from "@/lib/steal"
import {
  answeredText,
  NAME_PROMISE,
  dayLabel,
  firstName,
  lengthLine,
  possessive,
  stopCountText,
  summaryLine,
  tripDayCount,
  tripPageDates,
  whosInGroups,
  countsLine,
  namesWithheld,
  NAMES_HIDDEN,
  type TripAnswer,
  type VisitorKind,
  type WhosInRow,
} from "@/lib/trip-page"
import { madeByHref } from "@/lib/trip-owner"
import type { TripRsvp } from "./use-trip-rsvp"
import { PlanAnswers } from "./guest-answers"
import { Cohosts } from "./cohosts"
import { CohostBar } from "./cohost-bar"
import { setAskFirst } from "@/lib/guest-answers"
import { TripExtras, type PhotoFocus } from "./trip-extras"
import { CoverPhotos } from "./cover-photos"
import type { TripPhoto } from "@/lib/trip-extras"
import { DAY_STRIP_COUNT, photoAlt } from "@/lib/trip-photos"
import { AddPeopleSheet, copyText } from "@/components/add-people-sheet"
import { ADD_PARAM } from "@/lib/sitting-plan"
import { GroupChatButton } from "@/components/group-chat-button"

export interface TripPageStop {
  id: string
  title: string
  time?: string | null
  location?: string | null
  description?: string | null
  /** Story 118: "added by maya". Only ever set for people on the plan. */
  credit?: string | null
}

export interface TripPageDay {
  day: number
  date?: string | null
  activities: TripPageStop[]
}

export interface TripPageTrip {
  id: string
  slug?: string | null
  title: string
  isTrip: boolean
  location?: string | null
  start_date?: string | null
  end_date?: string | null
  date_tbd?: boolean | null
  user_id?: string | null
  host_name?: string | null
  host_avatar?: string | null
  /** False when the owner's profile is not open to this viewer: "made by" then has no link. */
  host_profile_open?: boolean
  /** False when the owner turned answers off: nobody is asked "are you in?". */
  answers_open?: boolean
  /** Listed on discover (story 63: stop addresses are then hidden from people outside the plan). */
  listed?: boolean
  /** The owner's "show exact addresses to everyone" (story 63). */
  show_exact_addresses?: boolean
  /** The owner's "show notes to everyone" (story 90). */
  show_notes_public?: boolean
  /** Story 103: on a private plan, whether people with the link may steal it. */
  allow_link_steal?: boolean
  /** Only for the owner: why an admin hid this from discover (story 78). */
  hidden_reason?: string | null
  /** The owner's "ask me before a new person sees details" (story 91). */
  ask_before_details?: boolean
  /**
   * Story 91: this viewer is on the plan (the owner, the share link, added by
   * the owner). False is the public view: no names, no answers list.
   */
  on_plan?: boolean
  /** The share link's code this viewer holds, if any (story 91). */
  share_token?: string | null
  /** False when only the owner can open it (a stolen copy they have not shared). */
  is_public?: boolean | null
  days: TripPageDay[]
}

export interface TripCredit {
  name: string
  href: string
}

const PILL_OUTLINE =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-3.5 text-sm font-semibold text-brand-ink transition hover:bg-brand-tint"
const BIG_PRIMARY =
  "bg-brand inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full px-6 font-display text-lg font-bold text-brand-ink transition hover:brightness-95"
const BIG_OUTLINE =
  "inline-flex min-h-[56px] items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-5 text-[15px] font-semibold text-brand-ink transition hover:bg-brand-tint"
const DASHED = "rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] text-center"

/** What the pinned bar shows in one line when its content needs more room than it has. */
export interface PinnedSummary {
  /** The line itself, e.g. "are you in?". */
  label: string
  /** The button that opens the full content above the page, e.g. "answer". */
  action: string
  /** Runs as the full content opens (e.g. "change" first reopens the question). */
  onAction?: () => void
  /** A row of its own in place of the line and its button, when nothing needs opening. */
  row?: ReactNode
}

/** The most of the screen's height the pinned bar may take, at any text size. */
export const PINNED_BAR_SHARE = 0.25

const BAR_FRAME =
  "inset-x-0 bottom-0 border-t-2 border-brand-ink bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3"

/**
 * The bar pinned to the bottom of a phone screen. It takes at most a quarter
 * of the screen's height. When its content needs more than that (large text,
 * a short screen, the first-name step), it shows one line instead, with a
 * button that opens the content in a panel above the page. It is fixed, so
 * the page keeps a gap of the bar's own height underneath: the last stop is
 * never hidden behind it.
 */
function PinnedBar({
  children,
  summary,
  closeWhen = false,
  openWhen = false,
}: {
  children: ReactNode
  summary?: PinnedSummary
  /** Closes the panel as this turns true (the answer was sent). */
  closeWhen?: boolean
  /**
   * Opens the panel once as this turns true: an answer arrived picked in the
   * address (an invite email's button), so the first-name step is shown
   * straight away rather than behind "answer" (story 42).
   */
  openWhen?: boolean
}) {
  const bar = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** When someone last tapped or typed in the bar. */
  const touched = useRef(0)
  const [height, setHeight] = useState(112)
  const [fits, setFits] = useState(true)
  const [open, setOpen] = useState(false)
  const fitted = useRef(true)
  const check = useRef<() => void>(() => {})
  const hasSummary = !!summary

  // The bar's own height, for the gap under the page.
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const update = () => setHeight(el.offsetHeight)
    update()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Whether the full content fits in a quarter of the screen. It is measured
  // in an invisible copy, so the answer is known whichever one is showing.
  useLayoutEffect(() => {
    const el = measure.current
    if (!el || !hasSummary) return
    const update = () => {
      const room = window.innerHeight * PINNED_BAR_SHARE
      const now = el.offsetHeight <= room + 0.5
      // The content outgrew the bar while someone was using it (the first-name
      // step appeared): carry on in the panel instead of making them find it.
      // Content that fits again goes back into the bar.
      if (fitted.current && !now && Date.now() - touched.current < 2000) setOpen(true)
      if (now) setOpen(false)
      fitted.current = now
      setFits(now)
    }
    check.current = update
    update()
    window.addEventListener("resize", update)
    if (typeof ResizeObserver === "undefined") return () => window.removeEventListener("resize", update)
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [hasSummary])

  // Look again after every change, before the screen is drawn: the first-name
  // step goes straight into the panel, never showing in the bar for a frame.
  useLayoutEffect(() => check.current())

  // Done (the answer was sent): the panel closes and the bar shows where things stand.
  const [wasDone, setWasDone] = useState(closeWhen)
  if (closeWhen !== wasDone) {
    setWasDone(closeWhen)
    if (closeWhen) setOpen(false)
  }

  const collapsed = !!summary && !fits

  const openedForAddress = useRef(false)
  useEffect(() => {
    if (!openWhen || !collapsed || openedForAddress.current) return
    openedForAddress.current = true
    setOpen(true)
  }, [openWhen, collapsed])

  const onTouch = () => {
    touched.current = Date.now()
  }

  return (
    <div className="lg:hidden">
      <div data-pinned-gap aria-hidden="true" style={{ height }} />
      {summary && (
        // The full content, laid out exactly as the bar would, never seen or reached.
        <div ref={measure} aria-hidden="true" inert className={`pointer-events-none invisible fixed ${BAR_FRAME}`}>
          {children}
        </div>
      )}
      <div
        ref={bar}
        data-pinned-bar
        onPointerDownCapture={onTouch}
        onKeyDownCapture={onTouch}
        // Never more than a quarter of the screen, whatever happens inside it.
        className={`fixed z-30 max-h-[25dvh] overflow-y-auto overscroll-contain ${BAR_FRAME}`}
      >
        {collapsed && summary.row ? (
          <div data-pinned-summary>{summary.row}</div>
        ) : collapsed ? (
          <div data-pinned-summary className="flex items-center justify-between gap-3">
            <span className="as-typed min-w-0 flex-1 break-words text-sm font-semibold leading-5">{summary.label}</span>
            <button
              ref={opener}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => {
                summary.onAction?.()
                setOpen(true)
              }}
              className="bg-brand inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 font-display text-base font-bold text-brand-ink"
            >
              {summary.action}
            </button>
          </div>
        ) : (
          children
        )}
      </div>
      {summary && !summary.row && (
        <DialogPrimitive.Root open={open && collapsed} onOpenChange={setOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-brand-ink/50 lg:hidden" />
            <DialogPrimitive.Content
              ref={panel}
              aria-describedby={undefined}
              onOpenAutoFocus={(e) => {
                // Straight into the first-name box when that is what's next.
                const field = panel.current?.querySelector<HTMLElement>("input")
                if (field) {
                  e.preventDefault()
                  field.focus()
                }
              }}
              onCloseAutoFocus={(e) => {
                // Back to the bar, not the top of the page: its button, or what replaced it.
                e.preventDefault()
                ;(opener.current ?? bar.current?.querySelector<HTMLElement>("button, a, input"))?.focus()
              }}
              className="brand-page fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-[28px] border-t-2 border-brand-ink bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lowercase text-brand-ink lg:hidden"
            >
              {/* Named for screen readers only: "made by" comes before the question on screen. */}
              <DialogPrimitive.Title className="sr-only">{summary.label}</DialogPrimitive.Title>
              <DialogPrimitive.Close className="inline-flex min-h-[44px] shrink-0 items-center self-end pl-3 text-sm font-semibold underline underline-offset-[3px]">
                close
              </DialogPrimitive.Close>
              {children}
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      )}
    </div>
  )
}

/** Copies the trip's short link and says so. */
function CopyLink({
  trip,
  className,
  shared = false,
  pending = false,
}: {
  trip: { id: string; slug?: string | null }
  className: string
  /** The plan's own share (owner, or someone it was sent to): the link asks "are you in?". */
  shared?: boolean
  /** Not yet known whether this is the owner's share: wait, so the owner never copies the plain link. */
  pending?: boolean
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  // Story 95: someone who opened the plan's share link passes on that same
  // link, signed in or not. It is kept on this device (story 91).
  const [pass, setPass] = useState<string | null>(null)
  useEffect(() => setPass(sharePass(trip.id)), [trip.id, pending, shared])
  // Otherwise the plan's own share hands out its share link (story 89), asked for.
  const fetched = useShareToken(trip.id, shared && !pass)
  const token = pass ?? fetched
  const waiting = shared && token === undefined
  const url = () => (pass || shared ? tripShareUrl({ ...trip, shareToken: token }, publicOrigin()) : tripUrl(trip, publicOrigin()))

  const onClick = async () => {
    logGrowthEvent("share_tapped", trip.id)
    countShare(trip.id)
    setState((await copyText(url())) ? "copied" : "failed")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState("idle"), 4000)
  }

  return (
    <>
      <button type="button" onClick={onClick} disabled={pending || waiting} aria-busy={pending || waiting || undefined} className={`${className} disabled:opacity-60`}>
        {state === "copied" ? (
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
        ) : (
          <Link2 className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
        )}
        {state === "copied" ? "link copied" : "copy link"}
      </button>
      <span role="status" className={state === "failed" ? "basis-full text-sm normal-case text-primary" : "sr-only"}>
        {state === "copied" && "link copied to your clipboard."}
        {state === "failed" && `couldn’t copy. the link is ${url()}`}
      </span>
    </>
  )
}

/** "save" for a visitor: keeps the plan in their saved list. Signed out, the save page asks for an email first. */
function SaveButton({ tripId, userId, className }: { tripId: string; userId: string | null; className: string }) {
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    createClient()
      .from("saved_itineraries")
      .select("itinerary_id")
      .eq("user_id", userId)
      .eq("itinerary_id", tripId)
      .eq("type", "save")
      .limit(1)
      .then(({ data }) => {
        if (!cancelled) setSaved(Array.isArray(data) && data.length > 0)
      })
    return () => {
      cancelled = true
    }
  }, [tripId, userId])

  const onClick = async () => {
    if (!userId) {
      // Story 94: an email address and nothing more, then back here with it saved.
      window.location.assign(saveHref(tripId, `${window.location.pathname}${window.location.search}`))
      return
    }
    if (busy) return
    setBusy(true)
    setFailed(false)
    const next = !saved
    setSaved(next)
    const { data, error } = await createClient().rpc("toggle_save", { user_uuid: userId, itinerary_uuid: tripId })
    if (error) {
      setSaved(!next)
      setFailed(true)
    } else {
      const stored = Array.isArray(data) ? data[0]?.is_saved : (data as { is_saved?: boolean } | null)?.is_saved
      if (typeof stored === "boolean") setSaved(stored)
    }
    setBusy(false)
  }

  return (
    <>
      <button type="button" aria-pressed={saved} onClick={onClick} className={className}>
        <Bookmark className="h-4 w-4" strokeWidth={2.5} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
        {saved ? "saved" : "save"}
      </button>
      <span role="status" className={failed ? "basis-full text-sm normal-case text-primary" : "sr-only"}>
        {failed && "that didn’t save. try again."}
      </span>
    </>
  )
}

/**
 * The owner's switch for answers. Off: nobody is asked "are you in?", not
 * even someone holding the shared link; answers already given stay.
 */
function AnswersSwitch({ trip }: { trip: TripPageTrip }) {
  const [open, setOpen] = useState(trip.answers_open !== false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()

  const onChange = async () => {
    if (busy) return
    const next = !open
    setBusy(true)
    setFailed(false)
    setOpen(next)
    try {
      const res = await fetch(`/api/itineraries/${trip.id}/invitations-toggle`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      })
      if (!res.ok) throw new Error(String(res.status))
    } catch {
      setOpen(!next)
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-brand-ink px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-semibold leading-5">
          take answers
        </label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={open}
          aria-describedby={`${id}-note`}
          disabled={busy}
          onClick={onChange}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-brand-ink transition ${open ? "bg-brand" : "bg-white"}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-5 w-5 rounded-full bg-brand-ink transition-transform ${open ? "translate-x-7" : "translate-x-1"}`}
          />
        </button>
      </div>
      <p id={`${id}-note`} className="text-[13px] leading-[18px] text-brand-muted">
        {open
          ? "people with the link can say i’m in, maybe or can’t."
          : "nobody is asked. everyone sees steal this " + (trip.isTrip ? "trip" : "event") + " instead."}
      </p>
      <span role="status" className={failed ? "text-sm normal-case text-primary" : "sr-only"}>
        {failed && "that didn’t change. try again."}
      </span>
    </div>
  )
}

/**
 * Story 91: the owner can hold new answers for approval. On: someone who
 * opens the share link, or answers, sees the public view until the owner
 * says ok in the answers list. Answers already given stay as they are.
 */
function AskFirstSwitch({ trip }: { trip: TripPageTrip }) {
  const [on, setOn] = useState(trip.ask_before_details === true)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()

  const onChange = async () => {
    if (busy) return
    const next = !on
    setBusy(true)
    setFailed(false)
    setOn(next)
    try {
      await setAskFirst(trip.id, next)
    } catch {
      setOn(!next)
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-brand-ink px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-semibold leading-5">
          ask me before a new person sees details
        </label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={on}
          aria-describedby={`${id}-note`}
          disabled={busy}
          onClick={onChange}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-brand-ink transition ${on ? "bg-brand" : "bg-white"}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-5 w-5 rounded-full bg-brand-ink transition-transform ${on ? "translate-x-7" : "translate-x-1"}`}
          />
        </button>
      </div>
      <p id={`${id}-note`} className="text-[13px] leading-[18px] text-brand-muted">
        {on
          ? "new answers wait for your ok. until then they see what everyone sees."
          : "anyone with your link sees addresses and notes."}
      </p>
      <span role="status" className={failed ? "text-sm normal-case text-primary" : "sr-only"}>
        {failed && "that didn’t change. try again."}
      </span>
    </div>
  )
}

/**
 * Story 63: on a plan listed on discover, the owner chooses whether everyone
 * sees each stop's exact address. Off by default: people who aren't on the
 * plan see the area.
 */
function AddressesSwitch({ trip }: { trip: TripPageTrip }) {
  return (
    <ShowToEveryoneSwitch
      tripId={trip.id}
      column="show_exact_addresses"
      initial={trip.show_exact_addresses === true}
      label="show exact addresses to everyone"
      onText="anyone who finds this on discover sees every address."
      offText={ADDRESS_SWITCH_OFF}
    />
  )
}

/**
 * Story 90: likewise for notes. Off by default: people who find the plan on
 * discover don't see them. The seed plans turn it on, because their notes are written for everyone.
 */
function NotesSwitch({ trip }: { trip: TripPageTrip }) {
  return (
    <ShowToEveryoneSwitch
      tripId={trip.id}
      column="show_notes_public"
      initial={trip.show_notes_public === true}
      label="show notes to everyone"
      onText="anyone who finds this on discover sees every note."
      offText={NOTE_SWITCH_OFF}
    />
  )
}

/**
 * Story 103: on a private plan, the owner chooses whether people with the
 * link can steal it. On by default. Plans on discover can always be stolen.
 */
function StealSwitch({ trip }: { trip: TripPageTrip }) {
  return (
    <ShowToEveryoneSwitch
      tripId={trip.id}
      column="allow_link_steal"
      initial={trip.allow_link_steal !== false}
      label={STEAL_SWITCH_LABEL}
      onText={STEAL_SWITCH_ON}
      offText={STEAL_SWITCH_OFF}
    />
  )
}

function ShowToEveryoneSwitch({
  tripId,
  column,
  initial,
  label,
  onText,
  offText,
}: {
  tripId: string
  column: "show_exact_addresses" | "show_notes_public" | "allow_link_steal"
  initial: boolean
  label: string
  onText: string
  offText: string
}) {
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()

  const onChange = async () => {
    if (busy) return
    const next = !on
    setBusy(true)
    setFailed(false)
    setOn(next)
    const { error } = await createClient().from("itineraries").update({ [column]: next }).eq("id", tripId)
    if (error) {
      setOn(!next)
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-brand-ink px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-semibold leading-5">
          {label}
        </label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={on}
          aria-describedby={`${id}-note`}
          disabled={busy}
          onClick={onChange}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-brand-ink transition ${on ? "bg-brand" : "bg-white"}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-5 w-5 rounded-full bg-brand-ink transition-transform ${on ? "translate-x-7" : "translate-x-1"}`}
          />
        </button>
      </div>
      <p id={`${id}-note`} className="text-[13px] leading-[18px] text-brand-muted">
        {on ? onText : offText}
      </p>
      <span role="status" className={failed ? "text-sm normal-case text-primary" : "sr-only"}>
        {failed && "that didn’t change. try again."}
      </span>
    </div>
  )
}

function StealButton({ tripId, noun }: { tripId: string; noun: string }) {
  return (
    <Link href={stealHref(tripId)} className={BIG_PRIMARY}>
      <Copy className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
      steal this {noun}
    </Link>
  )
}

const ANSWERS: { value: TripAnswer; label: string; icon: ReactNode }[] = [
  { value: "going", label: "i’m in", icon: <Check className="h-[16px] w-[16px] shrink-0" strokeWidth={3} aria-hidden="true" /> },
  { value: "maybe", label: "maybe", icon: <CircleHelp className="h-[16px] w-[16px] shrink-0" strokeWidth={2.5} aria-hidden="true" /> },
  { value: "no", label: "can’t", icon: <X className="h-[16px] w-[16px] shrink-0" strokeWidth={2.5} aria-hidden="true" /> },
]

/** "are you in?" and its three answers, then a first name for a guest. */
function Ask({
  rsvp,
  signedIn,
  hint,
  madeBy = "",
}: {
  rsvp: TripRsvp
  signedIn: boolean
  hint: string
  /** Who is asking, where this panel would otherwise cover the "made by" card. */
  madeBy?: string
}) {
  const nameId = useId()
  const errorId = useId()
  const promiseId = useId()
  return (
    <div className="flex flex-col gap-2">
      {madeBy && (
        <p data-asked-by className="min-w-0 break-words text-sm leading-5">
          <span className="text-brand-muted">made by</span> <span className="as-typed font-semibold">{madeBy}</span>
        </p>
      )}
      <div className="flex items-baseline justify-between gap-2">
        <span data-question className="text-sm font-semibold leading-5">are you in?</span>
        {!signedIn && <span className="text-[13px] leading-5 text-brand-muted">{hint}</span>}
      </div>
      {/* Three across; fewer per row once the words are too big to fit three. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5em),1fr))] gap-2 text-[15px]" role="group" aria-label="your answer">
        {ANSWERS.map((option) => {
          const on = rsvp.choice === option.value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              disabled={rsvp.sending}
              onClick={() => rsvp.pick(option.value)}
              className={`inline-flex min-h-[52px] min-w-0 items-center justify-center gap-[6px] rounded-full border-2 border-brand-ink text-[15px] font-semibold text-brand-ink transition disabled:opacity-60 ${
                on ? "bg-brand" : "bg-white hover:bg-brand-tint"
              }`}
            >
              {rsvp.sending && on ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : option.icon}
              {option.label}
            </button>
          )
        })}
      </div>
      {rsvp.asksName && (
        <form
          className="flex flex-col gap-1.5 pt-1"
          onSubmit={(e) => {
            e.preventDefault()
            rsvp.send()
          }}
        >
          <label htmlFor={nameId} className="text-sm font-semibold leading-5">
            your first name
          </label>
          <div className="flex gap-2">
            <input
              id={nameId}
              type="text"
              autoComplete="given-name"
              maxLength={40}
              placeholder="first name"
              value={rsvp.name}
              onChange={(e) => rsvp.setName(e.target.value)}
              aria-invalid={!!rsvp.error}
              aria-describedby={rsvp.error ? `${promiseId} ${errorId}` : promiseId}
              className="h-[52px] min-w-0 flex-1 rounded-full border-2 border-brand-ink bg-white px-4 text-base normal-case text-brand-ink placeholder:text-brand-muted focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            />
            <button
              type="submit"
              disabled={!rsvp.name.trim() || rsvp.sending}
              className="bg-brand h-[52px] shrink-0 rounded-full px-[22px] font-display text-base font-bold text-brand-ink disabled:opacity-40"
            >
              send
            </button>
          </div>
          <p id={promiseId} className="text-[13px] leading-[18px] text-brand-muted">
            {NAME_PROMISE}
          </p>
        </form>
      )}
      <p id={errorId} role="alert" className={rsvp.error ? "text-sm font-medium text-primary" : "sr-only"}>
        {rsvp.error}
      </p>
    </div>
  )
}

function Answered({ rsvp }: { rsvp: TripRsvp }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span role="status" className="as-typed flex items-center gap-1.5 text-sm font-semibold leading-5">
        <Check className="h-4 w-4 shrink-0" strokeWidth={3} aria-hidden="true" />
        {answeredText(rsvp.choice ?? "going", rsvp.name)}
      </span>
      <button
        type="button"
        onClick={rsvp.change}
        className="h-11 pl-3 pr-1 text-sm font-semibold text-brand-ink underline underline-offset-[3px]"
      >
        change
      </button>
    </div>
  )
}

function OwnerActions({ trip, noun, isOwner }: { trip: TripPageTrip; noun: string; isOwner: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] leading-[18px] text-brand-muted">
        {isOwner ? "you made this. this is what your friends see." : "this is what your friends see."}
      </span>
      <Link href={editHref(trip.id)} className={BIG_PRIMARY}>
        <Pencil className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
        edit {noun}
      </Link>
      <div className="flex flex-wrap gap-2">
        <AddPeopleSheet trip={trip} className={`${PILL_OUTLINE} min-h-[48px] flex-1`}>
          <UserPlus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
          add people
        </AddPeopleSheet>
        <Link href={`/itinerary/${trip.id}/print`} className={`${PILL_OUTLINE} min-h-[48px] flex-1`}>
          <Printer className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
          print cards
        </Link>
      </div>
      {/* Story 66: the photos discover shows first. Public, separate from the group album. */}
      {isOwner && (
        <Link href={coverHref(trip.id)} className={`${PILL_OUTLINE} min-h-[48px]`}>
          <ImageIcon className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
          cover media for discover
        </Link>
      )}
    </div>
  )
}

function WhosIn({ rows, invited, owner }: { rows: WhosInRow[]; invited: boolean; owner?: TripPageTrip }) {
  const groups = whosInGroups(rows)
  if (rows.length === 0 && owner) {
    // Story 65: nobody has answered, so the next step is the owner's.
    return (
      <AddPeopleSheet trip={owner} className={`${DASHED} flex min-h-[56px] w-full items-center justify-center gap-2 text-center bg-transparent px-5 py-[18px] font-display text-lg font-bold leading-6 text-brand-ink transition hover:bg-brand-tint`}>
        <UserPlus className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        nobody yet. add people
      </AddPeopleSheet>
    )
  }
  if (rows.length === 0) {
    return (
      <div className={`${DASHED} flex flex-col gap-1 px-5 py-[18px]`}>
        <p className="font-display text-lg font-bold leading-6">no answers yet</p>
        {invited && <p className="text-sm leading-5 text-brand-muted">be the first. it takes one tap and a first name.</p>}
      </div>
    )
  }
  // Counts only for someone the names are kept from. The names are not in
  // what the database sent, so there is nothing here to hide.
  if (namesWithheld(rows)) {
    return (
      <div data-whos-in="counts" className="flex flex-col gap-1 rounded-[14px] bg-brand-tint px-3 py-2.5">
        <p className="font-display text-lg font-bold leading-6">{countsLine(rows)}</p>
        <p className="text-[13px] leading-[18px] text-brand-muted">{NAMES_HIDDEN}</p>
      </div>
    )
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {groups.map((group) => (
        <li
          key={group.answer}
          className={`flex items-baseline gap-2.5 rounded-[14px] px-3 py-2.5 ${group.yours ? "bg-brand" : "bg-brand-tint"}`}
        >
          <span className="flex w-[76px] shrink-0 items-baseline gap-1.5">
            <span className="font-display text-xl font-bold leading-6">{group.count}</span>
            <span className="text-[13px] font-bold">{group.label}</span>
          </span>
          <span className="as-typed min-w-0 flex-1 break-words text-sm leading-5">{group.names}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * The site header holds the logo now; what is left above the title is the
 * share button: "add people" for the owner (story 65), "copy link" for anyone else.
 */
function TopBar({ trip, kind, pending }: { trip?: TripPageTrip | null; kind: VisitorKind; pending: boolean }) {
  // Story 117: "add people" on home opens the plan with this sheet up. Only once:
  // the mark leaves the address, so a reload or a copied address doesn't.
  const [startOpen, setStartOpen] = useState(false)
  const theirs = Boolean(trip) && kind === "owner"
  useEffect(() => {
    if (!theirs) return
    const url = new URL(window.location.href)
    if (url.searchParams.get(ADD_PARAM) !== "1") return
    url.searchParams.delete(ADD_PARAM)
    window.history.replaceState(window.history.state, "", url)
    setStartOpen(true)
  }, [theirs])
  if (!trip) return null
  const className = `${PILL_OUTLINE} lg:min-w-[132px] lg:px-4 lg:text-[15px]`
  return (
    <div className="flex justify-end lg:order-last lg:self-end">
      {kind === "owner" ? (
        <AddPeopleSheet trip={trip} className={className} startOpen={startOpen}>
          <UserPlus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
          add people
        </AddPeopleSheet>
      ) : (
        <CopyLink trip={trip} shared={kind !== "visitor"} pending={pending} className={className} />
      )}
    </div>
  )
}

function MadeBy({ trip, credit, className = "" }: { trip: TripPageTrip; credit: TripCredit | null; className?: string }) {
  const name = trip.host_name || "someone"
  const profileHref = madeByHref(trip.user_id, trip.host_profile_open)
  const person = (
    <>
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-ink font-display text-base font-bold text-white"
      >
        {trip.host_avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={trip.host_avatar} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="as-typed">{name.trim().charAt(0)}</span>
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-xs font-semibold leading-4 text-brand-muted">made by</span>
        <span
          className={`as-typed break-words text-base font-semibold leading-[22px] ${profileHref ? "underline underline-offset-[3px]" : ""}`}
        >
          {name}
        </span>
      </span>
    </>
  )
  return (
    <div
      className={`flex items-stretch rounded-[18px] border-2 border-brand-ink bg-white px-3 py-2 text-brand-ink shadow-[4px_4px_0_var(--brand-ink)] ${className}`}
    >
      {profileHref ? (
        <Link href={profileHref} className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2.5 pr-3 no-underline">
          {person}
        </Link>
      ) : (
        <span className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2.5 pr-3">{person}</span>
      )}
      {credit && (
        <Link
          href={credit.href}
          className="flex min-h-[48px] shrink-0 flex-col justify-center border-l-[1.5px] border-brand-line pl-3 no-underline"
        >
          <span className="text-xs font-semibold leading-4 text-brand-muted">stolen from</span>
          <span className="as-typed max-w-[40vw] truncate text-base font-semibold leading-[22px] underline underline-offset-[3px] lg:max-w-[200px]">
            {credit.name}
          </span>
        </Link>
      )}
    </div>
  )
}

/**
 * The trip page: what a friend sees when the link lands in the group chat,
 * and what the person who made it sees too. Direction A of the approved
 * file, with B's grouped day cards and the one-line summary under the title.
 */
export function TripPageView({
  trip,
  kind,
  isOwner,
  signedIn,
  userId = null,
  credit,
  rsvp,
  pending = false,
  cohost = false,
}: {
  trip: TripPageTrip
  kind: VisitorKind
  isOwner: boolean
  signedIn: boolean
  /** The signed-in person, for the extras they can add to. */
  userId?: string | null
  credit: TripCredit | null
  rsvp: TripRsvp
  /** True while the page is still finding out who is looking (the server's first HTML). */
  pending?: boolean
  /** Story 118: may add and change stops. */
  cohost?: boolean
}) {
  const noun = trip.isTrip ? "trip" : "event"
  const owner = firstName(trip.host_name) || "the organiser"
  const days = trip.days.filter((d) => d.activities.length > 0)
  const stops = days.flatMap((d) => d.activities)
  const hasDate = !trip.date_tbd && !!tripPageDates(trip.start_date, trip.end_date)
  const showDayHeads = trip.isTrip && (days.length > 1 || !!days[0]?.date)
  const invited = kind === "invited"
  const asking = invited && !rsvp.done
  const answered = invited && rsvp.done
  const rows = rsvp.rows
  // Story 95: until the page knows who is looking, nobody is offered "steal":
  // the owner never sees it on their own plan, not even for a moment.
  // A co-host who hasn't answered isn't offered it as the main thing to do (story 118).
  const visitor = kind === "visitor" && !pending && !cohost

  // Story 64: each day of a trip shows its first few photos, with "see all".
  const [photos, setPhotos] = useState<TripPhoto[]>([])
  const [photoFocus, setPhotoFocus] = useState<PhotoFocus | null>(null)
  // The owner's answers and co-hosts lists each reload when the other changes.
  const [answersChanged, setAnswersChanged] = useState(0)
  const [cohostsChanged, setCohostsChanged] = useState(0)
  const photoPlan = useMemo(
    () => ({ isTrip: trip.isTrip, start: trip.start_date, end: trip.end_date, planDays: trip.days.map((d) => d.day) }),
    [trip.isTrip, trip.start_date, trip.end_date, trip.days],
  )

  // Stops are numbered straight through the trip, not per day.
  const firstNumber = days.map((_, i) => days.slice(0, i).reduce((n, d) => n + d.activities.length, 0) + 1)
  const plan = (
    <section aria-labelledby="plan-heading" className="flex flex-col gap-3.5 lg:gap-4">
      <div className="flex items-baseline justify-between">
        <h2 id="plan-heading" className="font-display text-[22px] font-bold leading-7 lg:text-[26px] lg:leading-8">
          the plan
        </h2>
        <span className="text-[13px] font-semibold text-brand-muted lg:text-sm">{stopCountText(stops.length)}</span>
      </div>
      {!isOwner && !pending && <CohostBar tripId={trip.id} owner={owner} cohost={cohost} signedIn={signedIn} />}
      {days.map((day, i) => {
        return (
          <DayCard
            key={`${day.day}-${day.date ?? ""}`}
            className="mr-1"
            heading={showDayHeads ? `day ${day.day}` : undefined}
            detail={showDayHeads ? dayLabel(day.date) : undefined}
            startAt={firstNumber[i]}
            stops={day.activities.map((s) => ({
              id: s.id,
              title: s.title,
              time: s.time || null,
              place: s.location || null,
              note: s.description || null,
              credit: s.credit,
            }))}
          >
            {trip.isTrip && (
              <DayPhotos
                day={day.day}
                photos={photos.filter((p) => p.day === day.day)}
                onSeeAll={() => setPhotoFocus((f) => ({ day: day.day, n: (f?.n ?? 0) + 1 }))}
              />
            )}
          </DayCard>
        )
      })}
      {stops.length === 0 && (
        <div className={`${DASHED} flex flex-col items-center gap-1.5 px-5 py-6 lg:py-7`}>
          <p className="font-display text-lg font-bold leading-6">no stops yet</p>
          <p className="as-typed text-sm leading-5 text-brand-muted">
            {kind === "owner"
              ? `add them with “edit ${noun}”.`
              : invited
                ? `${possessive(owner)} still adding them. you can answer now and check back.`
                : `${possessive(owner)} still adding them. check back.`}
          </p>
        </div>
      )}
    </section>
  )

  // Story 103: the owner of a private plan can switch stealing off.
  const stealable = canSteal(trip)
  const wantYourOwn = stealable && (
    <>
      <h2 className="font-display text-lg font-bold leading-6">want your own version?</h2>
      <p className="as-typed mb-2.5 text-sm leading-5 text-brand-muted">
        steal it and change anything. {possessive(owner)} stays the same.
      </p>
      <StealButton tripId={trip.id} noun={noun} />
    </>
  )

  // Story 119: for the people on the plan, not someone who found it on discover.
  const until = pending || (kind === "visitor" && !cohost && trip.on_plan !== true) ? "" : daysUntil(trip.start_date, trip.end_date, undefined, trip.date_tbd)

  const header = (
    <div className="flex min-w-0 flex-col gap-2.5 lg:flex-1 lg:basis-[420px] lg:gap-3">
      {until && <p className="font-display text-lg font-bold leading-6 lg:text-xl">{until}</p>}
      <div className="flex items-center gap-2 lg:gap-2.5">
        <TypeLabel type={noun} ink className="lg:min-h-[28px] lg:px-3.5 lg:text-sm" />{" "}
        <span className="text-[13px] font-semibold lg:text-sm">
          {lengthLine({
            isTrip: trip.isTrip,
            days: hasDate ? tripDayCount(trip.start_date, trip.end_date) : days.length > 1 ? days.length : null,
            stops: stops.length,
          })}
        </span>
      </div>
      <h1 className="as-typed break-words font-display text-4xl font-bold leading-[38px] tracking-[-0.02em] lg:text-[56px] lg:leading-[58px]">
        {trip.title}
      </h1>
      <div className="flex flex-col gap-1 text-[15px] font-semibold leading-[22px] lg:flex-row lg:flex-wrap lg:gap-x-6 lg:gap-y-1.5 lg:text-[17px] lg:leading-6">
        {trip.location && (
          <span className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0" role="img" aria-label="place" />
            <span className="as-typed min-w-0 break-words">{trip.location}</span>
          </span>
        )}
        {/* A space for text readers: flex drops it on screen, and without it the server
            HTML read "Oaxaca, Mexicono date yet" (story 105). */}{" "}
        <span className="flex items-center gap-2">
          <Calendar className="h-4 w-4 shrink-0" role="img" aria-label="dates" />
          {hasDate ? (
            <span>{tripPageDates(trip.start_date, trip.end_date)}</span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="rounded-[11px] border-[1.5px] border-dashed border-brand-ink px-2.5 text-[13px] lg:text-sm">
                no date yet
              </span>{" "}
              <span className="as-typed text-[13px] lg:text-sm">
                {kind === "owner" ? "you’re still picking" : `${possessive(owner)} still picking`}
              </span>
            </span>
          )}
        </span>
      </div>
      <p className="as-typed mt-0.5 border-t-[1.5px] border-brand-ink pt-2.5 text-sm font-medium leading-5 lg:border-0 lg:pt-0 lg:text-base">
        {summaryLine(
          stops.map((s) => s.title),
          owner,
        )}
      </p>
    </div>
  )

  // The bar's one line, for when its content needs more than a quarter of the screen.
  const pinnedSummary: PinnedSummary | undefined =
    kind === "owner"
      ? { label: isOwner ? "you made this." : "this is what your friends see.", action: "edit or share" }
      : asking
        ? { label: "are you in?", action: "answer" }
        : answered
          ? { label: answeredText(rsvp.choice ?? "going", rsvp.name), action: "change", onAction: rsvp.change }
          : visitor
            ? {
                label: stealable ? `steal this ${noun}` : `save this ${noun}`,
                action: "",
                // Both stay one tap away, just smaller.
                row: (
                  <div className="flex flex-wrap items-center gap-2">
                    {stealable && (
                      <Link
                        href={stealHref(trip.id)}
                        className="bg-brand inline-flex min-h-[44px] min-w-[min(100%,10em)] flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-center font-display text-base font-bold leading-5 text-brand-ink"
                      >
                        <Copy className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                        <span className="min-w-0">steal this {noun}</span>
                      </Link>
                    )}
                    <SaveButton tripId={trip.id} userId={signedIn ? userId : null} className={`${PILL_OUTLINE} shrink-0`} />
                  </div>
                ),
              }
            : undefined

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />
      <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col lg:gap-6 lg:px-[5%] lg:pb-12 lg:pt-5 xl:px-0">
        <div className="bg-brand flex flex-col gap-[18px] rounded-b-[28px] px-5 pb-6 pt-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between lg:gap-x-8 lg:gap-y-6 lg:rounded-[28px] lg:px-9 lg:pb-9 lg:pt-8">
          <TopBar trip={trip} kind={kind} pending={pending} />
          {header}
          <MadeBy trip={trip} credit={credit} className="mt-1.5 lg:mt-0 lg:shrink-0" />
        </div>

        <main className="flex flex-1 flex-col gap-7 px-5 pb-6 pt-[22px] lg:flex-row lg:items-start lg:gap-x-12 lg:px-0 lg:pb-0 lg:pt-0">
          <div className="flex min-w-0 flex-col gap-7 lg:flex-[999_1_520px]">
            {kind === "owner" && isOwner && trip.hidden_reason && (
              <section
                role="note"
                aria-labelledby="hidden-heading"
                data-hidden-from-discover
                className="flex flex-col gap-1 rounded-[14px] border-2 border-brand-ink bg-white px-4 py-3"
              >
                <h2 id="hidden-heading" className="font-display text-lg font-bold leading-6">
                  hidden from discover
                </h2>
                <p className="text-sm leading-5">
                  tinerary took this {noun} off discover and explore. the reason given:
                </p>
                <p className="as-typed text-sm font-semibold leading-5">{trip.hidden_reason}</p>
                <p className="text-sm leading-5 text-brand-muted">
                  nothing else changed: your link, your people and your public or private setting are as they were.
                  questions?{" "}
                  <Link href="/settings?section=help" className="font-semibold text-brand-ink underline underline-offset-[3px]">
                    get help
                  </Link>
                </p>
              </section>
            )}
            {plan}
            {/* Story 93: someone not on the plan sees the public cover photos, never the group's. */}
            {kind === "visitor" && trip.on_plan !== true && <CoverPhotos tripId={trip.id} title={trip.title} noun={noun} place={trip.location} />}
            <TripExtras
              tripId={trip.id}
              tripTitle={trip.title}
              userId={userId}
              refreshKey={`${rsvp.done}:${rsvp.choice ?? ""}`}
              answer={rsvp.done ? rsvp.choice : null}
              plan={photoPlan}
              onPhotos={setPhotos}
              focusPhotosDay={photoFocus}
            />
            <p className="hidden text-[13px] leading-[18px] text-brand-muted lg:block">
              tinerary is a free way to plan trips and nights out with friends.{" "}
              <Link href="/about" className="font-semibold text-brand-ink underline underline-offset-[3px]">
                what is tinerary?
              </Link>
            </p>
          </div>

          {asking && stops.length > 0 && stealable && (
            <section className="flex flex-col gap-1 rounded-3xl border-2 border-brand-ink p-4 shadow-[4px_4px_0_var(--brand-ink)] lg:hidden">
              {wantYourOwn}
            </section>
          )}

          <aside className="flex min-w-0 flex-col gap-5 lg:flex-[1_1_320px]">
            {/* Story 91: the public view shows no names and no answers. */}
            {(kind !== "visitor" || trip.on_plan === true) && (
            <section
              aria-labelledby="whos-in-heading"
              className="flex flex-col gap-2.5 lg:mr-1 lg:gap-3 lg:rounded-3xl lg:border-2 lg:border-brand-ink lg:p-[18px] lg:shadow-[4px_4px_0_var(--brand-ink)]"
            >
              <h2 id="whos-in-heading" className="font-display text-[22px] font-bold leading-7">
                who’s in
              </h2>
              {rows === null ? (
                <div role="status" aria-busy="true" className="flex flex-col gap-1.5">
                  <span className="sr-only">loading answers</span>
                  {[0, 1, 2].map((i) => (
                    <span key={i} aria-hidden="true" className="brand-skeleton block h-11 rounded-[14px]" />
                  ))}
                </div>
              ) : (
                <WhosIn rows={rows} invited={invited} owner={kind === "owner" ? trip : undefined} />
              )}
              <GroupChatButton
                surface="plan page"
                plans={[{ id: trip.id, slug: trip.slug, title: trip.title, madeIt: isOwner, answersOpen: trip.answers_open, isPublic: trip.is_public }]}
                disabled={pending}
                className={`${PILL_OUTLINE} min-h-[52px] w-full text-[15px]`}
              />
              {kind === "owner" && isOwner && signedIn && <AnswersSwitch trip={trip} />}
              {kind === "owner" && isOwner && signedIn && trip.listed && <AddressesSwitch trip={trip} />}
              {kind === "owner" && isOwner && signedIn && trip.listed && <NotesSwitch trip={trip} />}
              {kind === "owner" && isOwner && signedIn && <AskFirstSwitch trip={trip} />}
              {kind === "owner" && isOwner && signedIn && !trip.listed && <StealSwitch trip={trip} />}
              {isOwner && signedIn && rows !== null && (
                <PlanAnswers
                  tripId={trip.id}
                  refreshKey={`${rows.map((r) => r.response).join(",")}:${cohostsChanged}`}
                  onChanged={() => {
                    rsvp.reload()
                    setAnswersChanged((n) => n + 1)
                  }}
                />
              )}
              {isOwner && signedIn && rows !== null && (
                <Cohosts
                  tripId={trip.id}
                  refreshKey={`${rows.map((r) => r.response).join(",")}:${answersChanged}`}
                  onChanged={() => setCohostsChanged((n) => n + 1)}
                />
              )}
              {asking && (
                <div className="hidden lg:block">
                  <Ask rsvp={rsvp} signedIn={signedIn} hint="no sign-up. just a first name." madeBy={trip.host_name || "someone"} />
                </div>
              )}
              {answered && (
                <div className="hidden lg:block">
                  <Answered rsvp={rsvp} />
                </div>
              )}
            </section>
            )}

            {kind === "owner" ? (
              <div className="hidden lg:block">
                <OwnerActions trip={trip} noun={noun} isOwner={isOwner} />
              </div>
            ) : (
              !pending &&
              (stops.length > 0 || answered || visitor) && (
                <div className="hidden flex-col gap-1 lg:flex">
                  {wantYourOwn}
                  {visitor && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      <SaveButton tripId={trip.id} userId={signedIn ? userId : null} className={`${PILL_OUTLINE} min-h-[48px] flex-1`} />
                    </div>
                  )}
                </div>
              )
            )}
          </aside>

          <footer className="flex flex-col text-[13px] leading-[18px] text-brand-muted lg:hidden">
            <p>tinerary is a free way to plan trips and nights out with friends.</p>
            <Link
              href="/about"
              className="inline-flex min-h-[44px] items-center self-start text-sm font-semibold text-brand-ink underline underline-offset-[3px]"
            >
              what is tinerary?
            </Link>
          </footer>
        </main>
      </div>

      {!(cohost && kind === "visitor") && (
      <PinnedBar summary={pinnedSummary} closeWhen={answered} openWhen={asking && rsvp.asksName && !!rsvp.choice}>
        {kind === "owner" && <OwnerActions trip={trip} noun={noun} isOwner={isOwner} />}
        {asking && (
          <Ask rsvp={rsvp} signedIn={signedIn} hint="no sign-up. just a first name." madeBy={trip.host_name || "someone"} />
        )}
        {answered && (
          <div className="flex flex-col gap-1">
            <Answered rsvp={rsvp} />
            {stealable && <StealButton tripId={trip.id} noun={noun} />}
          </div>
        )}
        {visitor && (
          <div className="flex flex-wrap items-center gap-2">
            {stealable && (
              <div className="min-w-0 flex-1">
                <StealButton tripId={trip.id} noun={noun} />
              </div>
            )}
            <SaveButton tripId={trip.id} userId={signedIn ? userId : null} className={BIG_OUTLINE} />
          </div>
        )}
      </PinnedBar>
      )}
    </div>
  )
}

/** The page's shape while the trip loads. */
export function TripPageSkeleton() {
  const frosted = "bg-white/60"
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />
      <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col lg:gap-6 lg:px-[5%] lg:pb-12 lg:pt-5 xl:px-0">
        <div className="bg-brand flex flex-col gap-[18px] rounded-b-[28px] px-5 pb-6 pt-3 lg:rounded-[28px] lg:px-9 lg:pb-9 lg:pt-8">
          <div aria-hidden="true" className="flex flex-col gap-3 motion-safe:animate-pulse">
            <div className={`h-[26px] w-16 rounded-full ${frosted}`} />
            <div className={`h-9 w-60 max-w-full rounded-[10px] ${frosted}`} />
            <div className={`h-4 w-[170px] rounded-lg ${frosted}`} />
            <div className={`h-4 w-[210px] rounded-lg ${frosted}`} />
            <div className={`h-[68px] rounded-[18px] lg:max-w-sm ${frosted}`} />
          </div>
        </div>
        <main className="flex flex-1 flex-col gap-3.5 px-5 pb-6 pt-[22px] lg:px-0">
          <div role="status" className="flex items-center gap-2.5 text-[15px] font-semibold">
            <span
              aria-hidden="true"
              className="h-[18px] w-[18px] rounded-full border-[3px] border-brand-ink border-r-transparent motion-safe:animate-spin"
            />
            loading the plan…
          </div>
          <div aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse lg:max-w-2xl">
            <div className="mb-1 h-4 w-[90px] rounded-lg bg-[color:var(--brand-disabled)]" />
            <div className="h-[46px] rounded-[18px] bg-[color:var(--brand-disabled)]" />
            <div className="h-[66px] rounded-[18px] bg-[color:var(--brand-disabled)]" />
            <div className="h-[46px] rounded-[18px] bg-[color:var(--brand-disabled)]" />
            <div className="mb-1 mt-2.5 h-4 w-[90px] rounded-lg bg-[color:var(--brand-disabled)]" />
            <div className="h-[46px] rounded-[18px] bg-[color:var(--brand-disabled)]" />
            <div className="h-[46px] rounded-[18px] bg-[color:var(--brand-disabled)]" />
          </div>
        </main>
      </div>
      <PinnedBar>
        <div aria-hidden="true" className="grid grid-cols-3 gap-2 pt-7 motion-safe:animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[52px] rounded-full bg-[color:var(--brand-disabled)]" />
          ))}
        </div>
      </PinnedBar>
    </div>
  )
}

/** The first few photos filed under one day of a trip, and "see all". */
function DayPhotos({ day, photos, onSeeAll }: { day: number; photos: TripPhoto[]; onSeeAll: () => void }) {
  if (photos.length === 0) return null
  return (
    <div className="flex items-center gap-2 border-t-[1.5px] border-brand-line px-3.5 py-2.5">
      <ul aria-label={`day ${day} photos`} className="flex min-w-0 flex-1 gap-1.5">
        {photos.slice(0, DAY_STRIP_COUNT).map((p) => (
          <li key={p.id} className="h-14 w-14 shrink-0 overflow-hidden rounded-[10px] bg-brand-tint">
            <img src={p.url} alt={photoAlt(p)} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          </li>
        ))}
      </ul>
      <button
        type="button"
        aria-label={`see all day ${day} photos`}
        onClick={onSeeAll}
        className="inline-flex min-h-[44px] shrink-0 items-center text-sm font-semibold underline underline-offset-[3px]"
      >
        see all{photos.length > DAY_STRIP_COUNT ? ` ${photos.length}` : ""}
      </button>
    </div>
  )
}
