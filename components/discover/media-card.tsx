"use client"

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Compass, Copy, MapPin, Pencil } from "lucide-react"
import { DiscoverCard, type DiscoverCardProps } from "@/components/discover/discover-card"
import { ReportButton } from "@/components/discover/report-button"
import { useInputKind } from "@/hooks/use-input-kind"
import { coverPanels, dragTarget, panelAt, panelCount } from "@/lib/cover-media"
import { cardMeta, SCRIM_BOTTOM } from "@/lib/discover"
import { stealHref } from "@/lib/steal"
import { editHref } from "@/lib/start-flow"
import { madeByHref } from "@/lib/trip-owner"
import { cn } from "@/lib/utils"

const INK = "rgba(31,20,32,"

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}

// The on-screen previous / next buttons are for a mouse. Until the person
// does anything the screen's own report decides; after that, what they did.
function controlClass(input: "keys" | "touch" | null) {
  if (input === "keys") return "flex"
  if (input === "touch") return "hidden"
  return "hidden [@media(hover:hover)_and_(pointer:fine)]:flex"
}

export interface MediaCardProps extends Pick<
  DiscoverCardProps,
  | "card"
  | "viewerId"
  | "onOpen"
  | "onSelect"
  | "selected"
  | "headingLevel"
  | "onSavedChange"
  | "onSteal"
  | "className"
> {
  /** The card on screen in the feed: ← and → move between its panels. */
  active?: boolean
  /**
   * Close enough to the screen to fetch every photo. Left out, the card works
   * it out itself (a grid on a scrolling page). Only the first photo is
   * fetched before then.
   */
  near?: boolean
  /** ← on the first panel, or a swipe back past it (story 67 leaves place mode). */
  onExitLeft?: () => void
  /** The visitor moved onto the plan panel (story 67 enters place mode). */
  onEnterPlan?: () => void
  /** Under the plan panel's actions (story 67: "more [place] plans"). */
  planFooter?: ReactNode
}

/**
 * Story 66: a discover card that leads with the owner's photos.
 *
 * Panels sideways: each photo full-bleed, then the plan card. The type,
 * place and dates, title, author and "steal this" sit on every photo over a
 * solid scrim, so they read on any picture (WCAG AA, see scrimContrast).
 * A swipe moves between panels on a phone; ← and → or the on-screen buttons
 * with a keyboard and mouse. A card without cover media is not drawn here:
 * the feed draws the plan card as it always has.
 */
export function MediaCard({
  card,
  viewerId,
  onOpen,
  onSelect,
  selected = false,
  headingLevel = "h2",
  onSavedChange,
  onSteal,
  active = false,
  near: nearProp,
  onExitLeft,
  onEnterPlan,
  planFooter,
  className,
}: MediaCardProps) {
  const titleId = useId()
  const article = useRef<HTMLElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const [reported, setReported] = useState(false)
  const [nearSelf, setNearSelf] = useState(false)
  const [current, setCurrent] = useState(0)
  const touch = useRef<{ x: number; y: number; left: number } | null>(null)
  // Story 87: a mouse drag moves between panels too (Denise). Touch is left
  // to the browser's own scrolling, so a phone swipe stays native.
  const drag = useRef<{ id: number; x: number; left: number; from: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const input = useInputKind()
  const panels = coverPanels(card.coverMedia, card.kind)
  const last = panels.length - 1
  const near = nearProp ?? nearSelf
  const authorHref = madeByHref(card.author.id, card.author.profileOpen)
  const own = !!viewerId && card.author.id === viewerId
  const reportable = !own

  // On a plain scrolling page the card watches for itself.
  useEffect(() => {
    if (nearProp !== undefined || nearSelf || !article.current) return
    if (typeof IntersectionObserver === "undefined") return setNearSelf(true)
    const watch = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNearSelf(true),
      {
        rootMargin: "50% 0px",
      },
    )
    watch.observe(article.current)
    return () => watch.disconnect()
  }, [nearProp, nearSelf])

  const goTo = useCallback((index: number) => {
    const el = row.current
    if (!el) return
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollTo({ left: index * el.clientWidth, behavior: smooth ? "smooth" : "auto" })
  }, [])

  // Story 88: the dots follow the finger, but anything heavier (story 67
  // turns the feed into this plan's place) waits until the row has come to
  // rest on the plan panel, so the snap is never interrupted by a redraw.
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onPlan = useRef(false)
  useEffect(() => () => void (settle.current && clearTimeout(settle.current)), [])
  const onScroll = () => {
    const el = row.current
    if (!el) return
    const at = panelAt(el.scrollLeft, el.clientWidth, panels.length)
    if (at !== current) setCurrent(at)
    if (settle.current) clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const now = row.current
      if (!now) return
      const rested = panelAt(now.scrollLeft, now.clientWidth, panels.length)
      const was = onPlan.current
      onPlan.current = rested === last
      if (onPlan.current && !was) onEnterPlan?.()
    }, 120)
  }

  // ← and →: between panels. Past the first panel, ← leaves (when someone
  // listens); past the last, → is left to the feed (the next plan).
  const step = useCallback(
    (event: KeyboardEvent | React.KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || typing(event.target))
        return
      const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
      if (!delta) return
      const el = row.current
      const at = el ? panelAt(el.scrollLeft, el.clientWidth, panels.length) : current
      if (delta < 0 && at === 0) {
        if (!onExitLeft) return
        event.preventDefault()
        onExitLeft()
        return
      }
      if (delta > 0 && at === last) return
      event.preventDefault()
      goTo(at + delta)
    },
    [current, goTo, last, onExitLeft, panels.length],
  )

  // The feed's own key handler runs on the way back up; this one runs first.
  useEffect(() => {
    if (!active || reported) return
    const onKey = (event: KeyboardEvent) => step(event)
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [active, reported, step])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = row.current
    if (e.pointerType !== "mouse" || e.button !== 0 || !el) return
    // The buttons and links on a panel keep their own clicks.
    if ((e.target as HTMLElement).closest?.("button, a, input, select, textarea")) return
    dragged.current = false
    drag.current = { id: e.pointerId, x: e.clientX, left: el.scrollLeft, from: panelAt(el.scrollLeft, el.clientWidth, panels.length), moved: false }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const el = row.current
    if (!d || !el || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    if (!d.moved) {
      if (Math.abs(dx) < 5) return
      d.moved = true
      el.setPointerCapture?.(e.pointerId)
      // Snapping would fight the hand; it comes back when the drag ends.
      el.style.scrollSnapType = "none"
      el.style.cursor = "grabbing"
    }
    e.preventDefault()
    el.scrollLeft = d.left - dx
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const el = row.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    if (!d.moved || !el) return
    dragged.current = true
    el.releasePointerCapture?.(e.pointerId)
    el.style.cursor = ""
    const to = dragTarget(d.from, e.clientX - d.x, el.clientWidth, panels.length)
    goTo(to)
    // Put snapping back once the row has settled on the panel.
    window.setTimeout(() => {
      if (row.current) row.current.style.scrollSnapType = ""
    }, 450)
  }

  if (reported || panels.length < 2) {
    return (
      <DiscoverCard
        card={{ ...card, coverMedia: [] }}
        viewerId={viewerId}
        onOpen={onOpen}
        onSelect={onSelect}
        selected={selected}
        headingLevel={headingLevel}
        onSavedChange={onSavedChange}
        onSteal={onSteal}
        footer={planFooter}
        className={className}
      />
    )
  }

  const bottom = `${INK}${SCRIM_BOTTOM})`
  const meta = cardMeta(card)
  const control = controlClass(input)
  const shadow = cn(
    selected
      ? "shadow-[0_0_0_3px_var(--brand-ink),7px_7px_0_3px_var(--brand-pink)]"
      : "shadow-[4px_4px_0_var(--brand-ink)]",
    "focus-visible:shadow-[0_0_0_3px_var(--brand-ink),7px_7px_0_3px_var(--brand-pink)]",
  )

  return (
    <article
      ref={article}
      aria-labelledby={titleId}
      aria-roledescription="card with photos"
      data-card-id={card.id}
      data-media-card="true"
      tabIndex={0}
      onFocus={onSelect}
      onKeyDown={active ? undefined : step}
      className={cn(
        "relative flex min-w-0 flex-col overflow-hidden rounded-3xl border-2 border-brand-ink bg-white outline-none",
        shadow,
        className,
      )}
    >
      <div
        ref={row}
        data-panels
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        // A drag is not a click: the link or card under the mouse stays put.
        onClickCapture={(e) => {
          if (!dragged.current) return
          dragged.current = false
          e.preventDefault()
          e.stopPropagation()
        }}
        onDragStart={(e) => e.preventDefault()}
        onTouchStart={(e) => {
          const t = e.touches[0]
          touch.current = { x: t.clientX, y: t.clientY, left: row.current?.scrollLeft ?? 0 }
        }}
        onTouchEnd={(e) => {
          const start = touch.current
          touch.current = null
          const t = e.changedTouches[0]
          if (!start || !t || !onExitLeft) return
          const dx = t.clientX - start.x
          const dy = Math.abs(t.clientY - start.y)
          // A swipe back while already on the first panel: out.
          if (start.left <= 1 && dx > 60 && dx > dy * 1.5) onExitLeft()
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {panels.map((panel) =>
          panel.type === "media" ? (
            <section
              key={panel.index}
              data-panel
              role="group"
              aria-roledescription="panel"
              aria-label={panel.label}
              className="relative flex w-full min-w-full flex-none snap-start snap-always flex-col overflow-hidden bg-brand-ink text-white"
            >
              {(panel.index === 0 || near) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  data-cover
                  src={panel.media.url}
                  alt=""
                  draggable={false}
                  // In the feed only the cards beside the screen are drawn at all, so
                  // the first photo is fetched ahead of the swipe that needs it.
                  loading={panel.index > 0 || nearProp !== undefined ? "eager" : "lazy"}
                  fetchPriority={active && panel.index === 0 ? "high" : undefined}
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              {/* At the largest text sizes the words can be taller than a short card:
                  then this layer scrolls over the photo, so nothing is cut off. */}
              <div
                data-panel-body
                className="absolute inset-0 flex flex-col overflow-y-auto"
              >
                <div className="relative flex flex-none justify-end px-2 pt-1.5">
                  {reportable && (
                    <ReportButton
                      tripId={card.id}
                      title={card.title}
                      kind={card.kind}
                      signedIn={!!viewerId}
                      hasMedia
                      onPhoto
                      onReported={() => setReported(true)}
                    />
                  )}
                </div>
                <div aria-hidden="true" className="min-h-[24px] flex-1" />
                <div
                  className={cn(
                    "pointer-events-none absolute inset-x-2 top-1/2 z-10 -translate-y-1/2 justify-between",
                    control,
                  )}
                >
                  {panel.index > 0 ? (
                    <button
                      type="button"
                      onClick={() => goTo(panel.index - 1)}
                      className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border-2 border-brand-ink bg-white text-brand-ink"
                    >
                      <ChevronLeft className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
                      <span className="sr-only">previous photo</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => goTo(panel.index + 1)}
                    className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border-2 border-brand-ink bg-white text-brand-ink"
                  >
                    <ChevronRight className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
                    <span className="sr-only">
                      {panel.index + 1 < last ? "next photo" : `see the ${card.kind}`}
                    </span>
                  </button>
                </div>
                <div
                  aria-hidden="true"
                  className="relative h-12 flex-none"
                  style={{ background: `linear-gradient(${INK}0), ${bottom})` }}
                />
                <div
                  data-scrim
                  className="relative flex flex-none flex-col gap-2.5 px-4 pb-3 pt-0.5"
                  style={{ background: bottom }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-7 flex-none items-center gap-[5px] rounded-full border-2 border-white bg-white pl-2 pr-[11px] text-[13px] font-bold text-brand-ink">
                      {card.kind === "trip" ? (
                        <Compass
                          className="h-[15px] w-[15px]"
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                      ) : (
                        <MapPin
                          className="h-[15px] w-[15px]"
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                      )}
                      <span>{card.kind}</span>
                    </span>
                    {meta && (
                      <span className="min-w-0 truncate text-sm font-semibold leading-5">
                        {meta}
                      </span>
                    )}
                  </div>
                  <p
                    id={panel.index === 0 ? titleId : undefined}
                    title={card.title}
                    className="as-typed line-clamp-3 break-words font-display text-[22px] font-bold leading-[26px] tracking-[-0.01em]"
                  >
                    {card.title}
                  </p>
                  {(() => {
                    const who = (
                      <>
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full border-2 border-white bg-brand-soft font-display text-[15px] font-bold text-brand-ink"
                        >
                          {card.author.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={card.author.avatarUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            card.author.name.charAt(0)
                          )}
                        </span>
                        <span className="min-w-0 truncate text-[15px] font-semibold">
                          <span className="sr-only">made </span>by{" "}
                          <span className="as-typed">{card.author.name}</span>
                        </span>
                      </>
                    )
                    return authorHref ? (
                      <Link
                        href={authorHref}
                        className="flex min-h-[44px] min-w-0 items-center gap-2 hover:underline"
                      >
                        {who}
                      </Link>
                    ) : (
                      <span className="flex min-h-[44px] min-w-0 items-center gap-2">{who}</span>
                    )
                  })()}
                  {/* Story 95: the owner never sees "steal this" on their own plan. */}
                  {own ? (
                    <Link
                      href={editHref(card.id)}
                      className="flex h-12 flex-none items-center justify-center gap-2 rounded-full border-2 border-white bg-white font-display text-base font-bold text-brand-ink hover:bg-brand-tint"
                    >
                      <Pencil className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
                      edit
                    </Link>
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
                  <Dots count={panels.length} at={panel.index} light />
                </div>
              </div>
            </section>
          ) : (
            <section
              key="plan"
              data-panel
              role="group"
              aria-roledescription="panel"
              aria-label={panel.label}
              className="relative flex w-full min-w-full flex-none snap-start snap-always flex-col overflow-y-auto bg-white"
            >
              <button
                type="button"
                onClick={() => goTo(0)}
                className={cn(
                  "mx-4 mt-3 h-11 flex-none items-center gap-1 self-start rounded-full border-2 border-brand-ink bg-white px-4 text-sm font-semibold text-brand-ink hover:bg-brand-tint",
                  control,
                )}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                back to the photos
              </button>
              <DiscoverCard
                card={card}
                viewerId={viewerId}
                onOpen={onOpen}
                headingLevel={headingLevel}
                onSavedChange={onSavedChange}
                onSteal={onSteal}
                panel
                hasMedia
                onReported={() => setReported(true)}
                footer={planFooter}
                className="flex-1"
              />
              <div className="flex-none pb-3">
                <Dots count={panels.length} at={panel.index} />
              </div>
            </section>
          ),
        )}
      </div>
    </article>
  )
}

/**
 * Where this panel sits in the row: a pill for this one, dots for the rest,
 * and "2 of 4" in words (story 87), so it's clear there is more to see.
 * Hidden from screen readers: each panel is already labelled "photo 2 of 3".
 */
function Dots({ count, at, light = false }: { count: number; at: number; light?: boolean }) {
  return (
    <div aria-hidden="true" data-panel-count className="flex items-center justify-center gap-1.5">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-2 rounded-full",
            i === at ? "w-6" : "w-2",
            light
              ? i === at
                ? "bg-white"
                : "bg-white/60"
              : i === at
                ? "bg-brand-ink"
                : "border-2 border-brand-ink",
          )}
        />
      ))}
      <span className={cn("ml-1.5 text-[13px] font-bold leading-4", light ? "text-white" : "text-brand-ink")}>
        {panelCount(at, count)}
      </span>
    </div>
  )
}
