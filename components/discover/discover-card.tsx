"use client"

import { saveHref } from "@/lib/save-steal"
import { editHref } from "@/lib/start-flow"
import { createElement, useEffect, useId, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { DeleteTrip } from "@/components/delete-trip"
import { ReportButton } from "@/components/discover/report-button"
import { ArrowRight, Bookmark, Check, Compass, Copy, Images, Link2, MapPin, Pencil, Share2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { stealHref } from "@/lib/steal"
import { madeByHref } from "@/lib/trip-owner"
import { publicOrigin, tripPath, tripUrl } from "@/lib/trip-link"
import { isOver } from "@/lib/trip-dates"
import { mediaLabel, planCover } from "@/lib/discover-view"
import {
  cardMeta,
  countsLine,
  coverLine,
  coverWord,
  moreStopsText,
  SCRIM_BOTTOM,
  SCRIM_TOP,
  type DiscoverCardData,
} from "@/lib/discover"

const ACTION =
  "inline-flex h-11 min-w-0 items-center justify-center gap-[5px] rounded-full border-2 border-brand-ink text-sm font-semibold text-brand-ink transition"

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export interface DiscoverCardProps {
  card: DiscoverCardData
  /** The signed-in person's id, or null. Saving needs an account. */
  viewerId: string | null
  /** Arrow-key selection in the desktop grid. */
  selected?: boolean
  onSelect?: () => void
  /** Called just before the trip page opens, so the feed can remember its place. */
  onOpen?: () => void
  /** Called after a save or un-save has been stored. */
  onSavedChange?: (saved: boolean) => void
  /** Called when "steal this" is tapped, before the steal page opens. */
  onSteal?: () => void
  /**
   * Story 68b: on discover's "plans" view, a card with cover media says how
   * many photos it has; tapping that switches to "photos" at this card.
   */
  onShowPhotos?: () => void
  headingLevel?: "h2" | "h3"
  /** On a profile every card is by the same person, so the author row is left out. */
  hideAuthor?: boolean
  /** A short mark beside the type label, e.g. "most stolen". */
  badge?: string
  /** The owner looking at their own card gets "edit" where "steal this" would be. */
  ownerEdit?: boolean
  /** With `ownerEdit`: "delete" beside "edit". Runs once the trip is gone. */
  onDeleted?: () => void
  /** Extra classes for the cover: its height differs between the grid and the swipe feed. */
  coverClassName?: string
  /** In the phone feed the card gives up its fixed heights so more of it fits on one screen. */
  compact?: boolean
  /**
   * In the swipe feed a cover photo fills the whole card and the words sit
   * over it on a dark scrim. Cards without a photo are drawn as usual.
   */
  immersive?: boolean
  /**
   * Story 66: drawn as the last panel of a card with cover photos. The panel
   * row is the card, so this draws no border, cover or focus stop of its own.
   */
  panel?: boolean
  /** Under the actions: discover's "more [place] plans" and "see the original" (story 67). */
  footer?: ReactNode
  /** The card had cover photos and they are reported now. */
  hasMedia?: boolean
  /** Called once this person has reported the card. */
  onReported?: () => void
  className?: string
}

// Story 88: in the phone feed the card has to fit its slot, or a swipe reads
// on inside the card before the feed moves. The card measures its own height
// (it is a size container there) and lets go of the extras when it is short:
// first the three-stop preview, then the steals and saves line, and on the
// smallest phones the gradient block shrinks and the "only plan here" note goes. "open"
// still shows everything.
const SHORT_HIDE = "[@container(max-height:540px)]:hidden"
const SHORTER_HIDE = "[@container(max-height:460px)]:hidden"

/**
 * One trip or event, person first: who made it, what it is, the first three
 * stops as a route, "steal this", then open / save / share.
 */
export function DiscoverCard({
  card,
  viewerId,
  selected = false,
  onSelect,
  onOpen,
  onSavedChange,
  onSteal,
  onShowPhotos,
  headingLevel = "h2",
  hideAuthor = false,
  badge,
  ownerEdit = false,
  onDeleted,
  coverClassName = "h-[104px]",
  compact = false,
  immersive = false,
  panel = false,
  footer,
  hasMedia = false,
  onReported,
  className,
}: DiscoverCardProps) {
  const titleId = useId()
  // A plan that is over still shows; its card says so unless it already carries a badge.
  const shownBadge = badge ?? (isOver(card.startDate, card.endDate, card.dateTbd) ? "past" : undefined)
  const [saved, setSaved] = useState(card.saved)
  const [saves, setSaves] = useState(card.saves)
  const [saving, setSaving] = useState(false)
  const [nativeShare, setNativeShare] = useState(false)
  const [shareState, setShareState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function")
    return () => void (timer.current && clearTimeout(timer.current))
  }, [])

  const href = tripPath(card)
  const url = () => tripUrl(card, publicOrigin())
  const counts = countsLine(card.steals, saves)
  const more = moreStopsText(card.stopCount, card.firstStops.length)
  const rows = card.firstStops.length + (more ? 1 : 0)
  const authorHref = madeByHref(card.author.id, card.author.profileOpen)
  const cover = planCover(card)
  const onPhoto = immersive && !panel && !!cover
  const photosLabel = onShowPhotos ? mediaLabel(card) : null
  const photosButton = photosLabel ? (
    <button
      type="button"
      onClick={onShowPhotos}
      data-show-photos
      aria-label={`${photosLabel}. show in photos view`}
      className="absolute bottom-2 right-2 z-10 inline-flex min-h-[32px] items-center gap-1 rounded-full border-2 border-brand-ink bg-white px-3 text-[13px] font-bold text-brand-ink shadow-[2px_2px_0_var(--brand-ink)] hover:bg-brand-tint"
    >
      <Images className="h-3.5 w-3.5 flex-none" strokeWidth={2.5} aria-hidden="true" />
      {photosLabel}
    </button>
  ) : null
  // Every public card can be reported, except by whoever made it.
  // Story 95: the owner never sees "steal this" on their own plan, wherever it shows.
  const own = ownerEdit || (!!viewerId && card.author.id === viewerId)
  const reportable = !own

  const toggleSave = async () => {
    if (!viewerId) {
      // Story 94: an email address and nothing more, then back here with it saved.
      window.location.assign(saveHref(card.id, `${window.location.pathname}${window.location.search}`))
      return
    }
    if (saving) return
    setSaving(true)
    const next = !saved
    setSaved(next)
    setSaves((n) => Math.max(0, n + (next ? 1 : -1)))
    const { data, error } = await createClient().rpc("toggle_save", { user_uuid: viewerId, itinerary_uuid: card.id })
    setSaving(false)
    if (error) {
      setSaved(!next)
      setSaves((n) => Math.max(0, n + (next ? -1 : 1)))
      return
    }
    const stored = Array.isArray(data) ? data[0]?.is_saved : (data as any)?.is_saved
    if (typeof stored === "boolean" && stored !== next) {
      setSaved(stored)
      setSaves((n) => Math.max(0, n + (stored ? 1 : -1)))
    }
    onSavedChange?.(typeof stored === "boolean" ? stored : next)
  }

  const share = async () => {
    logGrowthEvent("share_tapped", card.id)
    countShare(card.id)
    if (nativeShare) {
      try {
        await navigator.share({ title: card.title, url: url() })
      } catch {
        // Closing the share sheet is not an error.
      }
      return
    }
    setShareState((await copyText(url())) ? "copied" : "failed")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setShareState("idle"), 4000)
  }

  const author = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-10 w-10 flex-none items-center justify-center overflow-hidden rounded-full border-2 bg-brand-soft font-display text-[17px] font-bold text-brand-ink",
          onPhoto ? "border-white" : "border-brand-ink",
        )}
      >
        {card.author.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.author.avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          card.author.name.charAt(0)
        )}
      </span>
      <span className="min-w-0 truncate font-display text-base font-bold leading-5">{card.author.name}</span>
    </>
  )

  const head = (
    <>
      <div className={cn("flex items-center gap-2.5", hideAuthor ? "min-h-[28px]" : "min-h-[44px]")}>
        {hideAuthor ? null : authorHref ? (
          <Link href={authorHref} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 hover:underline">
            <span className="sr-only">made by </span>
            {author}
          </Link>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="sr-only">made by </span>
            {author}
          </span>
        )}
        <span className="inline-flex h-7 flex-none items-center gap-[5px] rounded-full border-2 border-brand-ink bg-brand-soft pl-2 pr-[11px] text-[13px] font-bold text-brand-ink">
          {card.kind === "trip" ? (
            <Compass className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          ) : (
            <MapPin className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          )}
          {card.kind}
        </span>
        {shownBadge && (
          <span className="bg-brand inline-flex h-7 flex-none items-center rounded-full border-2 border-brand-ink px-[11px] text-[13px] font-bold text-brand-ink">
            {shownBadge}
          </span>
        )}
        {reportable && (
          <ReportButton
            tripId={card.id}
            title={card.title}
            kind={card.kind}
            signedIn={!!viewerId}
            hasMedia={hasMedia}
            onReported={onReported}
            onPhoto={onPhoto}
            className="-mr-1"
          />
        )}
      </div>
    </>
  )
  const titleBlock = (
    <>
      <div className="flex flex-col gap-1">
        {createElement(
          headingLevel,
          {
            id: titleId,
            title: card.title,
            className: cn(
              "line-clamp-2 min-h-[48px] break-words font-display text-xl font-bold leading-6 tracking-[-0.01em]",
              compact && "min-h-0",
            ),
          },
          card.title,
        )}
        <p className={cn("truncate text-sm leading-5", onPhoto ? "text-white" : "text-brand-muted")}>{cardMeta(card)}</p>
        <p className={cn("min-h-[18px] truncate text-[13px] font-bold leading-[18px]", compact && !counts && "hidden", compact && SHORTER_HIDE)}>{counts}</p>
      </div>
    </>
  )
  const stops = (
    <>
      <ol aria-label="first stops" className={cn("relative flex h-[124px] flex-none list-none flex-col gap-1 p-0", compact && cn("h-auto", SHORT_HIDE))}>
        {rows > 1 && (
          <li aria-hidden="true" className={cn("absolute left-[9px] top-3.5 w-0.5", onPhoto ? "bg-white" : "bg-brand-ink")} style={{ height: (rows - 1) * 32 }} />
        )}
        {card.firstStops.map((stop, i) => (
          <li key={i} className="relative flex h-7 min-w-0 items-center gap-2.5">
            <span
              className={cn(
                "flex h-5 w-5 flex-none items-center justify-center rounded-full text-[11px] font-bold",
                onPhoto ? "bg-white text-brand-ink" : "bg-brand-ink text-white",
              )}
            >
              {i + 1}
            </span>
            <span className="truncate text-sm font-medium">{stop}</span>
          </li>
        ))}
        {more && (
          <li className="relative flex h-7 items-center gap-2.5">
            <span
              aria-hidden="true"
              className={cn("h-5 w-5 flex-none rounded-full border-2", onPhoto ? "border-white bg-brand-ink" : "border-brand-ink bg-white")}
            />
            <span className="text-[13px] font-bold">{more}</span>
          </li>
        )}
        {card.stopCount === 0 && <li className={cn("flex h-7 items-center text-sm", onPhoto ? "text-white" : "text-brand-muted")}>no stops yet</li>}
      </ol>
    </>
  )
  const actions = (
    <>
      {own ? (
        <div className={cn("grid flex-none gap-2", onDeleted && "grid-cols-2")}>
          <Link
            href={editHref(card.id)}
            className="flex h-12 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white font-display text-base font-bold text-brand-ink hover:bg-brand-tint"
          >
            <Pencil className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
            edit
          </Link>
          {onDeleted && <DeleteTrip id={card.id} title={card.title} kind={card.kind} variant="action" onDeleted={onDeleted} />}
        </div>
      ) : (
        <Link
          href={stealHref(card.id)}
          onClick={onSteal}
          className="bg-brand flex h-12 flex-none items-center justify-center gap-2 rounded-full border-2 border-brand-ink font-display text-base font-bold text-brand-ink hover:brightness-105"
        >
          <Copy className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
          steal this {card.kind}
        </Link>
      )}

      <div className="grid flex-none grid-cols-3 gap-2">
        <Link href={href} onClick={onOpen} className={cn(ACTION, "bg-white hover:bg-brand-tint")}>
          open
          <ArrowRight className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
        </Link>
        <button
          type="button"
          aria-pressed={saved}
          onClick={toggleSave}
          className={cn(ACTION, saved ? "bg-brand-ink text-white" : "bg-white hover:bg-brand-tint")}
        >
          <Bookmark className="h-[15px] w-[15px]" strokeWidth={2.5} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
          {saved ? "saved" : "save"}
        </button>
        <button type="button" onClick={share} className={cn(ACTION, "bg-white hover:bg-brand-tint")}>
          {nativeShare ? (
            <Share2 className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          ) : shareState === "copied" ? (
            <Check className="h-[15px] w-[15px]" strokeWidth={3} aria-hidden="true" />
          ) : (
            <Link2 className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          )}
          <span className="truncate">{nativeShare ? "share" : shareState === "copied" ? "copied" : "copy link"}</span>
        </button>
      </div>
      {footer}
      <span role="status" className={shareState === "failed" ? cn("break-all text-sm", onPhoto ? "text-white" : "text-primary") : "sr-only"}>
        {shareState === "copied" && "link copied to your clipboard."}
        {shareState === "failed" && `couldn’t copy. the link is ${url()}`}
      </span>
    </>
  )
  const shadow = cn(
    selected ? "shadow-[0_0_0_3px_var(--brand-ink),7px_7px_0_3px_var(--brand-pink)]" : "shadow-[4px_4px_0_var(--brand-ink)]",
    "focus-visible:shadow-[0_0_0_3px_var(--brand-ink),7px_7px_0_3px_var(--brand-pink)]",
  )

  if (onPhoto) {
    // The words only ever sit on the two solid bands; the fades between them
    // and the photo carry no text, so contrast never depends on the picture.
    const top = `rgba(31,20,32,${SCRIM_TOP})`
    const bottom = `rgba(31,20,32,${SCRIM_BOTTOM})`
    return (
      <article
        aria-labelledby={titleId}
        data-card-id={card.id}
        data-on-photo="true"
        tabIndex={0}
        onFocus={onSelect}
        className={cn(
          "relative flex min-w-0 flex-col overflow-hidden rounded-3xl border-2 border-brand-ink bg-brand-ink text-white outline-none",
          compact && "[container-type:size]",
          shadow,
          className,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cover ?? ""} alt="" loading={immersive ? "eager" : "lazy"} decoding="async" className="absolute inset-0 h-full w-full object-cover" />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="flex flex-none flex-col px-4 pb-1 pt-3.5" style={{ background: top }}>
            {head}
          </div>
          <div aria-hidden="true" className={cn("h-8 flex-none", compact && "[@container(min-height:401px)_and_(max-height:460px)]:h-3 [@container(max-height:400px)]:h-0")} style={{ background: `linear-gradient(${top}, rgba(31,20,32,0))` }} />
          <div className="relative min-h-[24px] flex-1">{photosButton}</div>
          <div aria-hidden="true" className={cn("h-10 flex-none", compact && "[@container(min-height:401px)_and_(max-height:460px)]:h-4 [@container(max-height:400px)]:h-0")} style={{ background: `linear-gradient(rgba(31,20,32,0), ${bottom})` }} />
          <div className="flex flex-none flex-col gap-3 px-4 pb-4 pt-1" style={{ background: bottom }}>
            {titleBlock}
            {stops}
            {actions}
          </div>
        </div>
      </article>
    )
  }

  if (panel) {
    return (
      <div className={cn("relative flex min-w-0 flex-col gap-3 bg-white px-4 pb-4 pt-3.5 text-brand-ink", className)}>
        {head}
        {titleBlock}
        {stops}
        {actions}
      </div>
    )
  }

  return (
    <article
      aria-labelledby={titleId}
      data-card-id={card.id}
      tabIndex={0}
      onFocus={onSelect}
      className={cn(
        "relative flex min-w-0 flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-white px-4 pb-4 pt-3.5 text-brand-ink outline-none",
        compact && "[container-type:size]",
        shadow,
        className,
      )}
    >
      {head}

      {cover ? (
        <div className={cn("relative flex-none overflow-hidden rounded-2xl border-2 border-brand-ink bg-brand-tint", coverClassName)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="" loading={immersive ? "eager" : "lazy"} decoding="async" className="absolute inset-0 h-full w-full object-cover" />
          {photosButton}
        </div>
      ) : (
        <div
          className={cn(
            "bg-brand flex flex-none flex-col justify-end gap-0.5 overflow-hidden rounded-2xl border-2 border-brand-ink px-3.5 pb-3 pt-2.5",
            // In the feed the cover gives up its room first; the big word only shows when it fits.
            compact && "[container-type:size] [@container(max-height:400px)]:min-h-0",
            coverClassName,
          )}
        >
          <span className="text-[13px] font-semibold leading-[18px]">{coverLine(card)}</span>
          <span
            className={cn(
              "truncate font-display text-[38px] font-bold leading-10 tracking-[-0.03em]",
              compact && "hidden [@container(min-height:80px)]:block",
            )}
          >
            {coverWord(card)}
          </span>
        </div>
      )}

      {titleBlock}

      {stops}

      {actions}
    </article>
  )
}

/** The card's outline while it loads. */
export function DiscoverCardSkeleton({ coverClassName = "h-[104px]", className }: { coverClassName?: string; className?: string }) {
  const block = "brand-skeleton block"
  return (
    <div
      aria-hidden="true"
      className={cn("flex min-w-0 flex-col gap-3 rounded-3xl border-2 border-brand-line bg-white px-4 pb-4 pt-3.5", className)}
    >
      <div className="flex min-h-[44px] items-center gap-2.5">
        <span className={cn(block, "h-10 w-10 flex-none rounded-full")} />
        <span className={cn(block, "h-4 w-28")} />
        <span className={cn(block, "ml-auto h-7 w-16 rounded-full")} />
      </div>
      <span className={cn(block, "flex-none rounded-2xl", coverClassName)} />
      <div className="flex flex-col gap-2">
        <span className={cn(block, "h-5 w-4/5")} />
        <span className={cn(block, "h-5 w-1/2")} />
        <span className={cn(block, "h-3.5 w-2/5")} />
      </div>
      <div className="flex h-[124px] flex-none flex-col gap-3 pt-1">
        <span className={cn(block, "h-4 w-3/5")} />
        <span className={cn(block, "h-4 w-1/2")} />
        <span className={cn(block, "h-4 w-2/3")} />
      </div>
      <span className={cn(block, "h-12 flex-none rounded-full")} />
      <div className="grid flex-none grid-cols-3 gap-2">
        <span className={cn(block, "h-11 rounded-full")} />
        <span className={cn(block, "h-11 rounded-full")} />
        <span className={cn(block, "h-11 rounded-full")} />
      </div>
    </div>
  )
}
