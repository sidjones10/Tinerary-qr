"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import * as Menu from "@radix-ui/react-dropdown-menu"
import { ArrowRight, Bookmark, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Compass, Copy, Flag, Link2, MapPin, MoreHorizontal, Pencil, X } from "lucide-react"
import { PlaceChip, PlaceEndCard, SwipeHint } from "@/components/discover/place-parts"
import { useSideSwipe } from "@/components/discover/use-side-swipe"
import { fullStep, showsPlaceStep, type PlaceSource, type SideStep, type SwipeDirection } from "@/lib/side-swipe"
import { ReportButton } from "@/components/discover/report-button"
import { FullHint, useFullHintSeen } from "@/components/discover/full-hint"
import { OpenOnMenu } from "@/components/open-on"
import { useSave } from "@/components/discover/use-save"
import { dragTarget, panelAt, panelCount } from "@/lib/cover-media"
import { coverLine, coverWord, moreStopsText, SCRIM_BOTTOM, type DiscoverCardData } from "@/lib/discover"
import { moreCountText, placeLabel } from "@/lib/discover-place"
import { fitSize, fullPanels, placeLengthParts, pullLeaves, type FullPanel } from "@/lib/full-screen"
import { stealHref } from "@/lib/steal"
import { editHref } from "@/lib/start-flow"
import { madeByHref } from "@/lib/trip-owner"
import { publicOrigin, tripPath, tripUrl } from "@/lib/trip-link"
import { cn } from "@/lib/utils"

/**
 * Story 101: discover in full screen.
 *
 * It fills the viewport and hides the site header. One plan per screen: up
 * and down is the next plan, one scrolling surface with snap points (story
 * 88), nothing behind it scrolls. Sideways is the plan's cover photos edge to
 * edge, then the plan card (story 87). A plan with no cover photo is one
 * gradient screen with the place name large. On a wide screen it is a centred
 * phone-shaped column on a dark background with four labelled buttons.
 *
 * Only what any visitor may see is here: discover's card data never carries
 * addresses, notes or guest names (story 91).
 */

const INK = "rgba(31,20,32,"
// Story 88: only the plan on screen and this many either side are drawn.
const DRAWN_EITHER_SIDE = 2

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}

const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth")

export interface FullScreenProps {
  /** The plans in the order they are shown (the everything feed, or a place's plans). */
  cards: DiscoverCardData[]
  loading: boolean
  /** Story 67: the place open now, or null. */
  place: { label: string; key: string | null; pageHref?: string | null } | null
  /** How many other discover plans share this plan's place (0 when none). */
  othersForPlace: (card: DiscoverCardData, index: number) => number
  selected: number
  onSelect: (index: number) => void
  onLeave: () => void
  onEnterPlace: (card: DiscoverCardData, source: PlaceSource) => void
  onLeavePlace: () => void
  /** Story 107: in place mode, the plan the place was entered from (it opens on its plan card). */
  enteredFrom: string | null
  /** Story 107: the plan whose panels open on its plan card. */
  planPanelFor: string | null
  /** Story 119: the plan that is first because it's for this person's city. */
  nearId?: string | null
  /** Story 107: a step past a plan's panels (its place, its page) or back out of a place. */
  onStep: (card: DiscoverCardData | undefined, step: SideStep, source: "swipe" | "key") => void
  /** Story 107: the first-time "swipe left for more [place]" hint for this plan, or null. */
  swipeHint: (card: DiscoverCardData) => string | null
  onOpen: (card: DiscoverCardData) => void
  onSaved: (card: DiscoverCardData) => void
  onSteal: (card: DiscoverCardData) => void
  viewerId: string | null
  /** "keys" or "touch", by what the device has. */
  inputKind: "keys" | "touch" | null
}

export function FullScreen(props: FullScreenProps) {
  const { cards, loading, place, selected, onSelect, onLeave, onEnterPlace, onLeavePlace, onOpen, viewerId, inputKind, enteredFrom, planPanelFor, onStep } = props
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const reported = useRef(selected)
  // Where a button or key is taking the feed. Until it gets there, the plans
  // it passes on the way are not reported, so quick presses add up.
  const target = useRef<{ index: number; from: number } | null>(null)
  const placeWas = useRef(place?.key ?? null)
  const [panel, setPanel] = useState({ at: 0, count: 1 })
  const total = cards.length + (place ? 1 : 0)
  const hint = useFullHintSeen(viewerId)
  const [hintOpen, setHintOpen] = useState(false)

  // The site header goes, and the page behind stays still.
  useEffect(() => {
    const html = document.documentElement
    html.setAttribute("data-discover-full", "")
    root.current?.focus({ preventScroll: true })
    return () => html.removeAttribute("data-discover-full")
  }, [])

  // Shown once per person, ever: it counts as seen as soon as it shows.
  useEffect(() => {
    if (loading || cards.length === 0 || hint.seen !== false) return
    setHintOpen(true)
    hint.markSeen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, cards.length, hint.seen])

  const slides = useCallback(() => [...(list.current?.querySelectorAll<HTMLElement>(":scope > li[data-slide]") ?? [])], [])

  // Follow the plan the feed says is current: on opening, when a place opens
  // or closes, and when something outside moves it. Instantly: the person
  // didn't move it themselves.
  useLayoutEffect(() => {
    const key = place?.key ?? null
    const placeChanged = key !== placeWas.current
    placeWas.current = key
    if (selected === reported.current && !placeChanged && list.current?.dataset.ready) return
    const el = slides()[selected]
    if (!el || !list.current) return
    reported.current = selected
    list.current.scrollTop = el.offsetTop
    list.current.dataset.ready = "1"
  }, [selected, place?.key, loading, slides])

  const frame = useRef(0)
  const onScroll = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const el = list.current
      if (!el || !(el.clientHeight > 0)) return
      const count = el.querySelectorAll(":scope > li[data-slide]").length
      const at = Math.min(Math.max(0, count - 1), Math.max(0, Math.round(el.scrollTop / el.clientHeight)))
      if (target.current) {
        const { index, from } = target.current
        const arrived = Math.abs(el.scrollTop - index * el.clientHeight) <= 2
        // Still on the way there: wait. Anywhere else, something else moved it.
        if (!arrived && at >= Math.min(index, from) && at <= Math.max(index, from)) return
        target.current = null
      }
      if (at === reported.current) return
      reported.current = at
      onSelect(at)
    })
  }, [onSelect])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const goToPlan = useCallback(
    (index: number) => {
      const to = Math.min(total - 1, Math.max(0, index))
      const el = slides()[to]
      if (!el || !list.current) return
      const from = list.current.clientHeight > 0 ? Math.round(list.current.scrollTop / list.current.clientHeight) : reported.current
      reported.current = to
      onSelect(to)
      const behavior = smooth()
      target.current = behavior === "smooth" ? { index: to, from } : null
      list.current.scrollTo({ top: el.offsetTop, behavior })
    },
    [onSelect, slides, total],
  )

  const row = useCallback(() => slides()[reported.current]?.querySelector<HTMLElement>("[data-panels]") ?? null, [slides])
  const goToPanel = useCallback(
    (delta: number) => {
      const el = row()
      if (!el) return
      const count = el.querySelectorAll(":scope > [data-panel]").length
      const at = panelAt(el.scrollLeft, el.clientWidth, count)
      const to = Math.min(count - 1, Math.max(0, at + delta))
      if (to === at) return
      el.scrollTo({ left: to * el.clientWidth, behavior: smooth() })
    },
    [row],
  )

  /**
   * Story 107: what a swipe (or arrow) in this direction does on plan
   * `index`: move between its panels, or a step past them.
   */
  const sideStep = useCallback(
    (dir: SwipeDirection, index: number): SideStep | "panel" | null => {
      const card = cards[index]
      const el = slides()[index]?.querySelector<HTMLElement>("[data-panels]")
      if (!card || !el) return dir === "right" && place ? "leave_place" : null
      const count = el.querySelectorAll(":scope > [data-panel]").length
      const at = panelAt(el.scrollLeft, el.clientWidth, count)
      return fullStep(dir, { at, count, inPlace: !!place, others: props.othersForPlace(card, index), entered: card.id === enteredFrom })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, slides, place, enteredFrom, props.othersForPlace],
  )
  const sideways = useCallback(
    (dir: SwipeDirection) => {
      const step = sideStep(dir, reported.current)
      if (step === "panel") goToPanel(dir === "left" ? 1 : -1)
      else if (step) onStep(cards[reported.current], step, "key")
    },
    [sideStep, goToPanel, onStep, cards],
  )
  const indexOf = (target: HTMLElement) => {
    const id = target.closest<HTMLElement>("li[data-plan]")?.dataset.plan
    return id ? cards.findIndex((card) => card.id === id) : -1
  }
  const swipe = useSideSwipe({
    canStart: (target) => !!target.closest("[data-panels]") && !target.closest("[data-handle]"),
    decide: (dir, target) => {
      const step = sideStep(dir, indexOf(target))
      return step === "panel" ? null : step
    },
    mover: (target) => target.closest<HTMLElement>("[data-card-id]"),
    onStep: (step, target) => onStep(cards[indexOf(target)], step, "swipe"),
  })

  // Arrow keys, enter and escape. No single-letter shortcuts.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
      if (typing(event.target)) return
      // A menu or the report sheet keeps its own keys.
      const inside = (event.target as HTMLElement | null)?.closest?.('[role="menu"], [role="dialog"]')
      if (inside && inside !== root.current) return
      if (event.key === "Escape") {
        event.preventDefault()
        onLeave()
        return
      }
      const plan = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (plan) {
        event.preventDefault()
        goToPlan(reported.current + plan)
        return
      }
      // Story 107: past the plan card, → goes on to the place, then the plan's page.
      const side = ({ ArrowRight: "left", ArrowLeft: "right" } as const)[event.key as "ArrowRight" | "ArrowLeft"]
      if (side) {
        event.preventDefault()
        sideways(side)
        return
      }
      if (event.key === "Enter") {
        const target = event.target as HTMLElement | null
        if (target && target !== document.body && target !== root.current && !target.matches("[data-card-id]")) return
        const card = cards[reported.current]
        if (!card) return
        event.preventDefault()
        onOpen(card)
        window.location.assign(tripPath(card))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [cards, sideways, goToPlan, onLeave, onOpen])

  // Pulling down leaves from the first plan, or from any plan by the handle.
  // Anywhere else the feed's own scrolling goes to the plan before.
  const touch = useRef<{ x: number; y: number; handle: boolean; top: boolean } | null>(null)
  const onTouchStart = (event: React.TouchEvent) => {
    swipe.onTouchStart(event)
    const t = event.touches[0]
    if (!t) return
    // A finger takes over from any move a key started.
    target.current = null
    const el = event.target as HTMLElement
    const body = el.closest?.<HTMLElement>("[data-panel-body], [data-panel]")
    touch.current = {
      x: t.clientX,
      y: t.clientY,
      handle: !!el.closest?.("[data-handle]"),
      top: reported.current === 0 && (list.current?.scrollTop ?? 0) <= 1 && (body?.scrollTop ?? 0) <= 1,
    }
  }
  const onTouchEnd = (event: React.TouchEvent) => {
    swipe.onTouchEnd(event)
    const start = touch.current
    touch.current = null
    const t = event.changedTouches[0]
    if (!start || !t) return
    if (pullLeaves({ fromHandle: start.handle, startedAtTop: start.top, dx: t.clientX - start.x, dy: t.clientY - start.y })) onLeave()
  }

  const keys = inputKind !== "touch"
  // Story 107: what the on-screen arrows do from the panel on screen (panel state keeps this fresh).
  const current = cards[selected]
  const currentLabel = current ? placeLabel(current) : ""
  const currentOthers = current ? props.othersForPlace(current, selected) : 0
  const next: SideStep | "panel" | null = !current
    ? null
    : fullStep("left", { at: panel.at, count: panel.count, inPlace: !!place, others: currentOthers, entered: current.id === enteredFrom })
  const back: SideStep | "panel" | null = !current
    ? null
    : fullStep("right", { at: panel.at, count: panel.count, inPlace: !!place, others: currentOthers, entered: current.id === enteredFrom })

  const side =
    "inline-flex min-h-12 items-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-5 text-[15px] font-bold text-brand-ink shadow-[3px_3px_0_var(--brand-pink)] hover:bg-brand-tint disabled:opacity-40"
  const leaveLabel = place ? "exit" : "leave full screen"

  return (
    <div
      ref={root}
      data-full-screen
      role="dialog"
      aria-modal="true"
      aria-label="discover, full screen"
      tabIndex={-1}
      className="fixed inset-0 z-[80] flex flex-col overscroll-none bg-brand-ink text-white outline-none"
    >
      {/* Wide screens: the wordmark and a labelled way out, as on page 12. */}
      <div className="hidden flex-none items-center justify-between px-7 pb-2 pt-5 lg:flex">
        <span className="font-display text-[26px] font-bold leading-none">tinerary</span>
        <button
          type="button"
          onClick={place ? onLeave : onLeave}
          aria-label={leaveLabel}
          className="inline-flex min-h-12 items-center gap-2.5 rounded-full border-2 border-white px-5 text-[15px] font-bold hover:bg-white/10"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={2.75} aria-hidden="true" />
          {leaveLabel}
          <kbd className="rounded-full bg-white px-2 py-0.5 text-[12px] font-bold text-brand-ink">esc</kbd>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-6 lg:pb-6">
        <div className="hidden justify-end lg:flex">
          <button type="button" className={side} onClick={() => sideways("right")} disabled={!back}>
            <ChevronLeft className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
            {back === "leave_place" ? "back to everything" : "previous photo"}
          </button>
        </div>

        <div
          data-full-column
          onTouchStart={onTouchStart}
          onTouchMove={swipe.onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={swipe.onTouchCancel}
          className="relative h-full w-full overflow-hidden bg-brand-ink lg:aspect-[9/18] lg:h-[calc(100dvh-120px)] lg:max-h-[880px] lg:w-auto lg:rounded-[28px] lg:border-2 lg:border-white lg:shadow-[7px_7px_0_var(--brand-pink)]"
        >
          {loading ? (
            <p role="status" className="flex h-full items-center justify-center gap-2 text-sm font-semibold">
              <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-[3px] border-white border-r-transparent motion-reduce:animate-none" />
              loading trips and events…
            </p>
          ) : cards.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
              <p className="font-display text-2xl font-bold">nothing to steal yet</p>
              <button type="button" onClick={onLeave} className="min-h-11 rounded-full border-2 border-white px-5 font-bold">
                leave full screen
              </button>
            </div>
          ) : (
            <ul
              ref={list}
              data-feed
              onScroll={onScroll}
              className="m-0 h-full list-none snap-y snap-mandatory overflow-y-auto overscroll-contain p-0 motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {cards.map((card, index) => {
                const drawn = Math.abs(index - selected) <= DRAWN_EITHER_SIDE
                return (
                  <li
                    key={card.id}
                    data-slide
                    data-plan={card.id}
                    data-title={card.title}
                    aria-hidden={drawn ? undefined : true}
                    className="relative h-full snap-start snap-always"
                  >
                    {drawn && (
                      <FullPlan
                        card={card}
                        active={index === selected}
                        close={Math.abs(index - selected) <= 1}
                        others={props.othersForPlace(card, index)}
                        inPlace={!!place}
                        viewerId={viewerId}
                        onEnterPlace={(source) => onEnterPlace(card, source)}
                        startOnPlan={card.id === planPanelFor || card.id === enteredFrom}
                        near={card.id === props.nearId}
                        entered={!!place && card.id === enteredFrom}
                        hint={props.swipeHint(card)}
                        onOpen={() => onOpen(card)}
                        onSaved={() => props.onSaved(card)}
                        onSteal={() => props.onSteal(card)}
                        onPanel={index === selected ? setPanel : undefined}
                      />
                    )}
                  </li>
                )
              })}
              {place && (
                <li data-slide className="relative flex h-full snap-start snap-always flex-col bg-white pt-20">
                  <PlaceEndCard label={place.label} count={cards.length} onLeave={onLeavePlace} pageHref={place.pageHref} className="min-h-0 flex-1 rounded-none" />
                </li>
              )}
            </ul>
          )}

          {/* Over the top of every plan: the handle, the place chip, and the way out. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 px-3 pt-2.5">
            <button
              type="button"
              data-handle
              onClick={onLeave}
              aria-label="pull down to leave full screen"
              className="pointer-events-auto absolute left-1/2 top-0 flex h-7 w-20 -translate-x-1/2 touch-none items-start justify-center pt-1.5"
            >
              <span aria-hidden="true" className="h-1.5 w-11 rounded-full border border-brand-ink bg-white" />
            </button>
            <div className="pointer-events-auto mt-3 min-w-0 text-brand-ink">
              {place && <PlaceChip label={place.label} count={cards.length} onLeave={onLeavePlace} />}
            </div>
            {place ? (
              <button
                type="button"
                onClick={onLeave}
                className="pointer-events-auto mt-3 inline-flex h-11 flex-none items-center rounded-full border-2 border-brand-ink bg-white px-4 text-[15px] font-bold text-brand-ink shadow-[3px_3px_0_var(--brand-ink)] lg:hidden"
              >
                exit
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeave}
                aria-label="leave full screen"
                className="pointer-events-auto mt-3 flex h-11 w-11 flex-none items-center justify-center rounded-full border-2 border-brand-ink bg-white text-brand-ink shadow-[3px_3px_0_var(--brand-ink)] lg:hidden"
              >
                <X className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
              </button>
            )}
          </div>

          {hintOpen && <FullHint keys={keys} onDone={() => setHintOpen(false)} />}
        </div>

        <div className="hidden items-center gap-6 lg:flex">
          <button type="button" className={side} onClick={() => sideways("left")} disabled={!next}>
            {next === "enter_place" ? `more ${currentLabel} plans` : next === "open" ? "open the plan" : "next photo"}
            <ChevronRight className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </button>
          <div role="group" aria-label="move between plans" className="flex max-w-[220px] flex-col items-start gap-3">
            <button type="button" className={side} onClick={() => goToPlan(reported.current - 1)} disabled={selected <= 0}>
              <ChevronUp className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
              previous plan
            </button>
            <button type="button" className={side} onClick={() => goToPlan(reported.current + 1)} disabled={selected >= total - 1}>
              <ChevronDown className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
              next plan
            </button>
            <p className="text-[15px] leading-[21px] text-white/85">the arrow keys do the same. a wheel or trackpad works too.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

/** One plan: its panels side by side. */
function FullPlan({
  card,
  active,
  close,
  near,
  others,
  inPlace,
  viewerId,
  onEnterPlace,
  onOpen,
  onSaved,
  onSteal,
  onPanel,
  startOnPlan,
  entered,
  hint,
}: {
  card: DiscoverCardData
  active: boolean
  /** On screen, or one away. */
  close: boolean
  near: boolean
  others: number
  inPlace: boolean
  viewerId: string | null
  onEnterPlace: (source: PlaceSource) => void
  startOnPlan: boolean
  entered: boolean
  hint: string | null
  onOpen: () => void
  onSaved: () => void
  onSteal: () => void
  onPanel?: (panel: { at: number; count: number }) => void
}) {
  const titleId = useId()
  const row = useRef<HTMLDivElement>(null)
  const [reported, setReported] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle")
  const { saved, toggle } = useSave(card, viewerId, (now) => now && onSaved())
  const panels: FullPanel[] = reported ? [{ type: "gradient", index: 0, label: `the ${card.kind}` }] : fullPanels(card)
  const [at, setAt] = useState(0)
  const own = !!viewerId && card.author.id === viewerId
  const label = placeLabel(card)
  // Tapping the place opens place mode, where there is more than one plan for it.
  const placeTap = !inPlace && label && others > 0 ? () => onEnterPlace("place_name") : null

  useEffect(() => {
    onPanel?.({ at, count: panels.length })
  }, [onPanel, at, panels.length])

  // Story 107: a place entered from this plan, or coming back from its page,
  // opens on its plan card (the last panel).
  useLayoutEffect(() => {
    const el = row.current
    if (!startOnPlan || !el || panels.length < 2) return
    el.scrollLeft = (panels.length - 1) * el.clientWidth
    setAt(panels.length - 1)
    // Only when it is asked for, not on every new panel count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startOnPlan])

  const onScroll = () => {
    const el = row.current
    if (!el) return
    const now = panelAt(el.scrollLeft, el.clientWidth, panels.length)
    if (now !== at) setAt(now)
  }

  // Story 87: a mouse drag moves between panels too. Touch is left to the
  // browser's own scrolling, so a phone swipe stays native.
  const drag = useRef<{ id: number; x: number; left: number; from: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = row.current
    if (e.pointerType !== "mouse" || e.button !== 0 || !el) return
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
    el.scrollTo({ left: to * el.clientWidth, behavior: smooth() })
    window.setTimeout(() => {
      if (row.current) row.current.style.scrollSnapType = ""
    }, 450)
  }

  const copyLink = async () => {
    const url = tripUrl(card, publicOrigin())
    try {
      await navigator.clipboard.writeText(url)
      setCopied("copied")
    } catch {
      setCopied("failed")
    }
    window.setTimeout(() => setCopied("idle"), 4000)
  }

  const shared = {
    card,
    titleId,
    own,
    saved,
    onSave: toggle,
    onSteal,
    onReport: own ? null : () => setReportOpen(true),
    onCopy: copyLink,
    placeTap,
    count: panels.length,
    pin: showsPlaceStep({ inPlace, others }),
    nearText: near && label ? `near you · ${label.toLowerCase()}` : null,
    viewerId,
  }

  return (
    <article aria-labelledby={titleId} data-card-id={card.id} tabIndex={-1} className="relative h-full w-full outline-none">
      <div
        ref={row}
        data-panels
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (!dragged.current) return
          dragged.current = false
          e.preventDefault()
          e.stopPropagation()
        }}
        onDragStart={(e) => e.preventDefault()}
        className={cn(
          "flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          // Story 107: on the plan card of the plan a place was entered from, a swipe
          // right goes back out of the place, so the browser doesn't move to the photos.
          entered && at === panels.length - 1 && "touch-pan-y [&_*]:touch-pan-y",
        )}
      >
        {panels.map((panel) =>
          panel.type === "photo" ? (
            <PhotoPanel key={panel.index} panel={panel} active={active} close={close} {...shared} />
          ) : panel.type === "plan" ? (
            <PlanPanel key="plan" panel={panel} others={others} inPlace={inPlace} onEnterPlace={() => onEnterPlace("button")} onOpen={onOpen} {...shared} />
          ) : (
            <GradientPanel key="gradient" panel={panel} others={others} inPlace={inPlace} onEnterPlace={() => onEnterPlace("button")} {...shared} />
          ),
        )}
      </div>
      {hint && <SwipeHint text={hint} className="top-[30%]" />}
      {!own && (
        <ReportButton
          tripId={card.id}
          title={card.title}
          kind={card.kind}
          signedIn={!!viewerId}
          hasMedia={(card.coverMedia?.length ?? 0) > 0}
          trigger={false}
          open={reportOpen}
          onOpenChange={setReportOpen}
          onReported={() => setReported(true)}
        />
      )}
      <span role="status" className={copied === "failed" ? "absolute inset-x-4 top-20 z-30 break-all rounded-2xl bg-white p-3 text-sm text-brand-ink" : "sr-only"}>
        {copied === "copied" && "link copied to your clipboard."}
        {copied === "failed" && `couldn’t copy. the link is ${tripUrl(card, publicOrigin())}`}
      </span>
    </article>
  )
}

interface PanelBits {
  card: DiscoverCardData
  titleId: string
  own: boolean
  saved: boolean
  onSave: () => void
  onSteal: () => void
  onReport: (() => void) | null
  onCopy: () => void
  placeTap: (() => void) | null
  count: number
  /** Story 107: a small pin after the plan card's dot, for the place step. */
  pin: boolean
  /** Story 119: "near you · san antonio", or null. */
  nearText: string | null
  viewerId: string | null
}

const section = "relative h-full w-full min-w-full flex-none snap-start snap-always"

/** Page 3: the photo edge to edge, a dark fade, white words. */
function PhotoPanel({ panel, active, close, ...bits }: PanelBits & { panel: Extract<FullPanel, { type: "photo" }>; active: boolean; close: boolean }) {
  const { card, titleId } = bits
  const bottom = `${INK}${SCRIM_BOTTOM})`
  const { place, length } = placeLengthParts(card)
  return (
    <section data-panel="photo" role="group" aria-roledescription="panel" aria-label={panel.label} className={cn(section, "overflow-hidden bg-brand-ink text-white")}>
      {(panel.index === 0 || close) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          data-cover
          src={panel.media.url}
          alt=""
          draggable={false}
          loading="eager"
          fetchPriority={active && panel.index === 0 ? "high" : undefined}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {/* At the largest text sizes the words can be taller than the screen: then
          this layer scrolls over the photo, so nothing is cut off. */}
      <div data-panel-body className="absolute inset-0 flex flex-col overflow-y-auto">
        <div aria-hidden="true" className="min-h-[96px] flex-1" />
        <div aria-hidden="true" className="h-28 flex-none" style={{ background: `linear-gradient(${INK}0), ${bottom})` }} />
        <div data-scrim className="flex flex-none flex-col gap-3 px-5 pb-[max(14px,env(safe-area-inset-bottom))]" style={{ background: bottom }}>
          {panel.index === 0 && bits.nearText && <NearYou text={bits.nearText} className="bg-brand" />}
          <MadeBy card={card} light />
          {createTitle(panel.index === 0 ? titleId : undefined, card.title, "text-[28px] leading-[1.15] text-white")}
          <PlaceLine kind={card.kind} place={place} length={length} onPlace={bits.placeTap} light />
          <Actions {...bits} variant="photo" />
          <Dots count={bits.count} at={panel.index} pin={bits.pin} light />
        </div>
      </div>
    </section>
  )
}

/** Page 5: the plan card, last, after the photos. */
function PlanPanel({
  panel,
  others,
  inPlace,
  onEnterPlace,
  onOpen,
  ...bits
}: PanelBits & { panel: Extract<FullPanel, { type: "plan" }>; others: number; inPlace: boolean; onEnterPlace: () => void; onOpen: () => void }) {
  const { card } = bits
  const { place } = placeLengthParts(card)
  return (
    <section data-panel="plan" role="group" aria-roledescription="panel" aria-label={panel.label} className={cn(section, "overflow-y-auto bg-white text-brand-ink")}>
      <div className="flex min-h-full flex-col gap-3 px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-20">
        <div className="flex items-center gap-2">
          <KindPill kind={card.kind} dark />
          <span className="min-w-0 truncate text-sm font-semibold text-brand-muted">{coverLine(card)}</span>
        </div>
        {createTitle(undefined, card.title, "text-[26px] leading-[1.15]")}
        {place && (
          <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold">
            <MapPin className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
            <Place place={place} onPlace={bits.placeTap} />
          </p>
        )}
        <MadeBy card={card} />
        <Route card={card} label="the route" />
        <div aria-hidden="true" className="min-h-2 flex-1" />
        <Steal {...bits} tone="gradient" />
        <div className="grid flex-none grid-cols-3 gap-2">
          <Link
            href={tripPath(card)}
            onClick={onOpen}
            className="inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white text-sm font-semibold hover:bg-brand-tint"
          >
            <ArrowRight className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
            open
          </Link>
          <SaveButton saved={bits.saved} onSave={bits.onSave} className="h-11 text-sm" />
          <More {...bits} className="h-11 w-full" />
        </div>
        <MorePlaces label={placeLabel(card)} others={inPlace ? 0 : others} onMore={onEnterPlace} />
        <Dots count={bits.count} at={panel.index} pin={bits.pin} />
      </div>
    </section>
  )
}

/** Page 6: no cover photo. The gradient, the place large, the first three stops. */
function GradientPanel({
  panel,
  others,
  inPlace,
  onEnterPlace,
  ...bits
}: PanelBits & { panel: Extract<FullPanel, { type: "gradient" }>; others: number; inPlace: boolean; onEnterPlace: () => void }) {
  const { card, titleId } = bits
  const big = placeLabel(card) || coverWord(card)
  return (
    <section data-panel="gradient" role="group" aria-roledescription="panel" aria-label={panel.label} className={cn(section, "bg-brand overflow-y-auto text-brand-ink")}>
      <div className="flex min-h-full flex-col gap-3 px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-20">
        {bits.nearText && <NearYou text={bits.nearText} className="bg-white" />}
        <div className="flex items-center gap-2">
          <KindPill kind={card.kind} />
          <span className="min-w-0 truncate text-sm font-bold">{coverLine(card)}</span>
        </div>
        {bits.placeTap ? (
          <button type="button" onClick={bits.placeTap} className="block w-full text-left">
            <BigPlace text={big} />
          </button>
        ) : (
          <BigPlace text={big} />
        )}
        {createTitle(titleId, card.title, "text-[24px] leading-[1.15]")}
        <MadeBy card={card} />
        <Route card={card} label="first three stops" pills />
        <div aria-hidden="true" className="min-h-2 flex-1" />
        <MorePlaces label={placeLabel(card)} others={inPlace ? 0 : others} onMore={onEnterPlace} />
        <Actions {...bits} variant="gradient" />
        <Dots count={bits.count} at={panel.index} pin={bits.pin} />
      </div>
    </section>
  )
}

/** Story 119: why this plan is the first one. */
function NearYou({ text, className }: { text: string; className: string }) {
  return (
    <p data-near className={cn("max-w-full self-start rounded-full border-2 border-brand-ink px-3 py-0.5 text-[13px] font-bold leading-5 text-brand-ink", className)}>
      {text}
    </p>
  )
}

function createTitle(id: string | undefined, title: string, size: string) {
  const className = cn("as-typed line-clamp-3 break-words font-display font-bold tracking-[-0.01em]", size)
  return id ? (
    <h2 id={id} title={title} className={className}>
      {title}
    </h2>
  ) : (
    <p title={title} className={className}>
      {title}
    </p>
  )
}

/**
 * The place name as large as fits, two lines at most: "big bend national
 * park" has to fit a small phone. Measured in the browser; words wrap whole.
 */
function BigPlace({ text }: { text: string }) {
  const el = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const fit = () => {
      node.style.overflowWrap = "normal"
      const size = fitSize((px) => {
        node.style.fontSize = `${px}px`
        const lines = Math.round(node.getBoundingClientRect().height / (px * 0.95))
        return lines <= 2 && node.scrollWidth <= node.clientWidth + 1
      })
      node.style.fontSize = `${size}px`
      node.style.overflowWrap = ""
    }
    fit()
    if (typeof ResizeObserver === "undefined") return
    let width = node.clientWidth
    const watch = new ResizeObserver(() => {
      if (node.clientWidth === width) return
      width = node.clientWidth
      fit()
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [text])
  return (
    <span
      ref={el}
      data-place-big
      className="as-typed block w-full font-display font-bold leading-[0.95] tracking-[-0.03em] [overflow-wrap:anywhere]"
      style={{ fontSize: 76 }}
    >
      {text}
    </span>
  )
}

function KindPill({ kind, dark = false }: { kind: "trip" | "event"; dark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 flex-none items-center gap-[5px] rounded-full border-2 pl-2 pr-[11px] text-[13px] font-bold",
        dark ? "border-brand-ink bg-brand-ink text-white" : "border-brand-ink bg-white text-brand-ink",
      )}
    >
      {kind === "trip" ? <Compass className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" /> : <MapPin className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />}
      {kind}
    </span>
  )
}

function Place({ place, onPlace, light = false }: { place: string; onPlace: (() => void) | null; light?: boolean }) {
  if (!onPlace) return <span className="as-typed truncate">{place}</span>
  return (
    <button
      type="button"
      onClick={onPlace}
      className={cn("as-typed -my-2 inline-flex min-h-11 min-w-0 items-center break-words text-left underline decoration-2 underline-offset-[3px]", light ? "decoration-white/70" : "decoration-brand-ink/50")}
    >
      {place}
    </button>
  )
}

/** "[trip] new orleans · 3 days": the place opens place mode. */
function PlaceLine({ kind, place, length, onPlace, light = false }: { kind: "trip" | "event"; place: string; length: string; onPlace: (() => void) | null; light?: boolean }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-semibold">
      <KindPill kind={kind} />
      <span className={cn("flex min-w-0 flex-wrap items-center gap-x-1", light && "text-white")}>
        {place && <Place place={place} onPlace={onPlace} light={light} />}
        {place && length && <span aria-hidden="true">·</span>}
        <span className="flex-none">{length}</span>
      </span>
    </div>
  )
}

function MadeBy({ card, light = false }: { card: DiscoverCardData; light?: boolean }) {
  const href = madeByHref(card.author.id, card.author.profileOpen)
  const who = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full border-2 bg-brand-soft font-display text-[15px] font-bold text-brand-ink",
          light ? "border-white" : "border-brand-ink",
        )}
      >
        {card.author.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.author.avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          card.author.name.charAt(0)
        )}
      </span>
      <span className="min-w-0 truncate text-[15px] font-semibold">
        made by <span className="as-typed">{card.author.name}</span>
      </span>
    </>
  )
  return href ? (
    <Link href={href} className="flex min-h-11 min-w-0 items-center gap-2 self-start hover:underline">
      {who}
    </Link>
  ) : (
    <span className="flex min-h-11 min-w-0 items-center gap-2">{who}</span>
  )
}

/** The first stops: names only, as on every discover card. Never an address or a note. */
function Route({ card, label, pills = false }: { card: DiscoverCardData; label: string; pills?: boolean }) {
  const more = moreStopsText(card.stopCount, card.firstStops.length)
  if (card.firstStops.length === 0) return <p className="text-sm font-semibold">no stops yet</p>
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-bold">{label}</p>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {card.firstStops.map((stop, i) => (
          <li key={i} className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand-ink text-[12px] font-bold text-white">{i + 1}</span>
            <span
              className={cn(
                "as-typed min-w-0 truncate rounded-full border-2 border-brand-ink bg-white px-3.5 py-1.5 text-[15px] font-semibold",
                pills ? "shadow-[2px_2px_0_var(--brand-ink)]" : "flex-1 rounded-xl",
              )}
            >
              {stop}
            </span>
          </li>
        ))}
      </ol>
      {more && <p className="text-[13px] font-bold">{more} inside</p>}
    </div>
  )
}

function MorePlaces({ label, others, onMore }: { label: string; others: number; onMore: () => void }) {
  if (!label || others <= 0) return null
  return (
    <button
      type="button"
      onClick={onMore}
      className="flex h-11 w-full flex-none items-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 text-[15px] font-bold text-brand-ink hover:bg-brand-tint"
    >
      <ChevronDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.75} aria-hidden="true" />
      <span className="as-typed min-w-0 flex-1 truncate text-left">more {label} plans</span>
      <span className="flex-none text-sm font-semibold text-brand-muted">{moreCountText(others)}</span>
    </button>
  )
}

/** Steal (or edit, for the owner: story 95), save and more, in a row. */
function Actions(bits: PanelBits & { variant: "photo" | "gradient" }) {
  return (
    // At the largest text sizes save and more wrap under "steal", which keeps its words.
    <div className="flex flex-none flex-wrap items-center gap-2">
      <Steal {...bits} tone={bits.variant === "photo" ? "gradient" : "dark"} className="min-w-0 grow basis-1/2" />
      <SaveButton saved={bits.saved} onSave={bits.onSave} className="h-12 px-4 text-[15px]" />
      <More {...bits} className="h-12 w-12" />
    </div>
  )
}

function Steal({ card, own, onSteal, tone, className }: PanelBits & { tone: "gradient" | "dark"; className?: string }) {
  if (own) {
    return (
      <Link
        href={editHref(card.id)}
        className={cn("flex h-12 flex-none items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white font-display text-base font-bold text-brand-ink hover:bg-brand-tint", className)}
      >
        <Pencil className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
        edit
      </Link>
    )
  }
  return (
    <Link
      href={stealHref(card.id)}
      onClick={onSteal}
      className={cn(
        "flex h-12 flex-none items-center justify-center gap-2 rounded-full border-2 border-brand-ink px-3 font-display text-base font-bold",
        tone === "gradient" ? "bg-brand text-brand-ink hover:brightness-105" : "bg-brand-ink text-white hover:bg-brand-ink/90",
        className,
      )}
    >
      <Copy className="h-[17px] w-[17px] flex-none" strokeWidth={2.5} aria-hidden="true" />
      <span className="truncate">steal this {card.kind}</span>
    </Link>
  )
}

function SaveButton({ saved, onSave, className }: { saved: boolean; onSave: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={saved}
      onClick={onSave}
      className={cn(
        "inline-flex flex-none items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink font-semibold",
        saved ? "bg-brand-ink text-white" : "bg-white text-brand-ink hover:bg-brand-tint",
        className,
      )}
    >
      <Bookmark className="h-[15px] w-[15px]" strokeWidth={2.5} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
      {saved ? "saved" : "save"}
    </button>
  )
}

/** "more": report, copy link and, signed in, what the app opens on. */
function More({ card, onReport, onCopy, viewerId, className }: PanelBits & { className?: string }) {
  const item = "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-[15px] font-semibold outline-none data-[highlighted]:bg-brand-tint"
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label="more"
        className={cn("inline-flex flex-none items-center justify-center rounded-full border-2 border-brand-ink bg-white text-brand-ink hover:bg-brand-tint", className)}
      >
        <MoreHorizontal className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={6}
          className="z-[95] min-w-[200px] rounded-2xl border-2 border-brand-ink bg-white p-1.5 text-brand-ink shadow-[3px_3px_0_var(--brand-ink)]"
        >
          {onReport && (
            <Menu.Item className={item} onSelect={() => onReport()}>
              <Flag className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              report this {card.kind}
            </Menu.Item>
          )}
          <Menu.Item className={item} onSelect={() => onCopy()}>
            <Link2 className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            copy link
          </Menu.Item>
          {viewerId && <OpenOnMenu userId={viewerId} />}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

/**
 * Where this panel sits: a pill for this one, dots for the photos, and a
 * different shape for the last, the plan card, so it is clear it is there.
 * "2 of 4" in words too (story 87). Hidden from screen readers: each panel is
 * labelled already.
 */
function Dots({ count, at, pin = false, light = false }: { count: number; at: number; pin?: boolean; light?: boolean }): ReactNode {
  return (
    <div aria-hidden="true" data-panel-count className="flex flex-none items-center justify-center gap-1.5 pt-0.5">
      {Array.from({ length: count }, (_, i) => {
        const plan = i === count - 1
        const here = i === at
        return (
          <span
            key={i}
            data-dot={plan ? "plan" : "photo"}
            className={cn(
              "h-2",
              here ? "w-6" : "w-2",
              plan ? "rounded-[2px]" : "rounded-full",
              light ? (here ? "bg-white" : "bg-white/60") : here ? "bg-brand-ink" : "border-2 border-brand-ink",
            )}
          />
        )
      })}
      {/* Story 107: what comes after the plan card, a step into its place. */}
      {pin && <MapPin data-dot="place" className={cn("h-3 w-3 flex-none", light ? "text-white/80" : "text-brand-ink")} strokeWidth={3} aria-hidden="true" />}
      {count > 1 && <span className={cn("ml-1.5 text-[13px] font-bold leading-4", light ? "text-white" : "text-brand-ink")}>{panelCount(at, count)}</span>}
    </div>
  )
}
