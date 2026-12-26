"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Check, Link2, Mail, Share } from "lucide-react"
import { OpenByLinkAsk } from "@/components/open-by-link-ask"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { useClosed } from "@/lib/open-by-link"
import { useShareToken } from "@/lib/share-link"
import { publicOrigin, tripShareUrl } from "@/lib/trip-link"
import { tripPageDates } from "@/lib/trip-page"
import { LINK_SEES_ALL } from "@/lib/who-sees"

/** Story 65: the one line under the sheet's buttons. */
export const ADD_PEOPLE_LINE = "anyone with this link can answer. no sign-up, just a first name."

/** Story 95: the line in the "email it" draft, above the link. */
export const EMAIL_IT_LINE = "tap the link and say if you’re in. no sign-up."

/**
 * "email it": the device's mail app with a short note filled in: a greeting,
 * the title, the dates and the place, one line on what to do, and the link
 * (story 95). No address: they pick who. Title and place go in as typed.
 */
export function emailItHref(title: string, url: string, details: { dates?: string | null; place?: string | null } = {}): string {
  const subject = title.trim() || "a plan on tinerary"
  const dates = details.dates?.trim()
  const place = details.place?.trim()
  const lines = ["hi!", "", subject, ...(dates ? [dates] : []), ...(place ? [place] : []), "", EMAIL_IT_LINE, url]
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`
}

/** The dates line for the email: "mar 5 – mar 7", nothing when the plan has none. */
export function emailDates(trip: { start_date?: string | null; end_date?: string | null; date_tbd?: boolean | null }): string {
  return trip.date_tbd ? "" : tripPageDates(trip.start_date, trip.end_date)
}

/** The link as people read it: no https://. */
function shownLink(url: string): string {
  return url.replace(/^https?:\/\//, "")
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path (insecure context, permission denied).
  }
  try {
    const field = document.createElement("textarea")
    field.value = text
    field.setAttribute("readonly", "")
    field.style.position = "fixed"
    field.style.opacity = "0"
    document.body.appendChild(field)
    field.select()
    const ok = document.execCommand("copy")
    field.remove()
    return ok
  } catch {
    return false
  }
}

export const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
export const PRIMARY = `bg-brand inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full border-0 px-5 font-display text-lg font-bold text-brand-ink transition hover:brightness-95 ${FOCUS}`
export const OUTLINE = `inline-flex min-h-[52px] min-w-[min(100%,8em)] flex-1 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 text-base font-semibold text-brand-ink no-underline transition hover:bg-brand-tint ${FOCUS}`

/** A sheet from the bottom on a phone, a small window on a desktop. */
export const SHEET =
  "brand-page fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-[28px] border-t-2 border-brand-ink bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 lowercase text-brand-ink md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:w-[440px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[28px] md:border-2 md:p-6"

/** True where the device has a share sheet (most phones). Checked after load, so the server's HTML never offers it. */
export function useCanShare(): boolean {
  const [canShare, setCanShare] = useState(false)
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), [])
  return canShare
}

/**
 * What the sheet holds: the link with "copy link", "share" where the device
 * has a share sheet, "email it", and the one line about answering.
 */
export function AddPeopleBody({
  title,
  url,
  canShare,
  onShared,
  dates,
  place,
}: {
  title: string
  url: string
  canShare: boolean
  /** For the "email it" draft (story 95). */
  dates?: string | null
  place?: string | null
  /** Called when the link is copied, shared or emailed. */
  onShared?: () => void
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const copy = async () => {
    const ok = await copyText(url)
    setState(ok ? "copied" : "failed")
    if (ok) onShared?.()
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState("idle"), 4000)
  }

  const share = async () => {
    try {
      await navigator.share({ title, url })
      onShared?.()
    } catch {
      // closed without sharing
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 rounded-[18px] border-2 border-brand-ink bg-white px-4 py-3">
        <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">your link</span>
        <span data-add-people-link className="select-all font-display text-lg font-bold leading-6 normal-case [overflow-wrap:anywhere]">
          {shownLink(url)}
        </span>
      </div>
      <p data-link-sees className="text-sm leading-5 text-brand-muted">{LINK_SEES_ALL}</p>
      <button type="button" onClick={copy} className={`${PRIMARY} ${state === "copied" ? "!bg-brand-ink !text-white" : ""}`}>
        {state === "copied" ? (
          <Check className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden="true" />
        ) : (
          <Link2 className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        )}
        {state === "copied" ? "copied" : "copy link"}
      </button>
      <div className="flex flex-wrap gap-2.5">
        {canShare && (
          <button type="button" onClick={share} className={OUTLINE}>
            <Share className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} aria-hidden="true" />
            share
          </button>
        )}
        <a href={emailItHref(title, url, { dates, place })} onClick={() => onShared?.()} className={OUTLINE}>
          <Mail className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} aria-hidden="true" />
          email it
        </a>
      </div>
      <p className="text-sm leading-5 text-brand-muted">{ADD_PEOPLE_LINE}</p>
      <span role="status" className={state === "failed" ? "text-sm normal-case text-primary" : "sr-only"}>
        {state === "copied" && "link copied to your clipboard."}
        {state === "failed" && `couldn’t copy. press and hold the link to copy it.`}
      </span>
    </div>
  )
}

/**
 * "add people": the owner's one way to hand out the plan. A sheet from the
 * bottom on a phone, a small window on a desktop. The link carries the share
 * mark, so the people it reaches are asked "are you in?".
 */
export function AddPeopleSheet({
  trip,
  className,
  children,
  disabled = false,
  startOpen = false,
}: {
  trip: {
    id: string
    slug?: string | null
    shareToken?: string | null
    title: string
    start_date?: string | null
    end_date?: string | null
    date_tbd?: boolean | null
    location?: string | null
    /** False when only the owner can open it: they are asked before the link shows. */
    is_public?: boolean | null
  }
  className: string
  /** The button's face. Defaults to "add people". */
  children?: ReactNode
  disabled?: boolean
  /** Turns true to open it without a tap (story 117: "add people" on home). */
  startOpen?: boolean
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (startOpen) setOpen(true)
  }, [startOpen])
  const canShare = useCanShare()
  const closed = useClosed(trip.id, trip.is_public)
  // The plan's share link (story 89), asked for ahead of the tap.
  const fetched = useShareToken(trip.id, !trip.shareToken)
  const token = trip.shareToken ?? fetched
  const url = open && token !== undefined ? tripShareUrl({ ...trip, shareToken: token }, publicOrigin()) : ""

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button type="button" disabled={disabled} aria-busy={disabled || undefined} className={`${className} disabled:opacity-60`}>
          {children ?? "add people"}
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={SHEET}
        >
          <div className="flex items-center justify-between gap-3">
            <DialogPrimitive.Title className="font-display text-2xl font-bold leading-7">add people</DialogPrimitive.Title>
            <DialogPrimitive.Close className={`inline-flex min-h-[44px] shrink-0 items-center pl-3 text-sm font-semibold underline underline-offset-[3px] ${FOCUS}`}>
              close
            </DialogPrimitive.Close>
          </div>
          {open && closed && <OpenByLinkAsk tripId={trip.id} className={PRIMARY} />}
          {open && !closed && url && (
            <AddPeopleBody
              title={trip.title}
              url={url}
              canShare={canShare}
              dates={emailDates(trip)}
              place={trip.location}
              onShared={() => {
                logGrowthEvent("share_tapped", trip.id)
                countShare(trip.id)
              }}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
