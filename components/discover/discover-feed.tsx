"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronUp } from "lucide-react"
import { StartLink } from "@/components/start/start-link"
import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { MediaCard } from "@/components/discover/media-card"
import { fetchDiscoverCards } from "@/lib/discover-data"
import { DISCOVER_FILTERS, emptyTitle, filterCards, moveSelection, type DiscoverCardData, type DiscoverFilter } from "@/lib/discover"
import { rememberFeedPosition, takeFeedPosition } from "@/lib/feed-position"
import { tripPath } from "@/lib/trip-link"
import { cn } from "@/lib/utils"
import { useInputKind } from "@/hooks/use-input-kind"
import { ViewToggle } from "@/components/discover/view-toggle"
import { useDiscoverView } from "@/components/discover/use-discover-view"
import { slideFor, type DiscoverView } from "@/lib/discover-view"
import { logDiscoverViewEvent } from "@/lib/discover-view-events"

/** The grid is for the saved, liked and profile lists only; discover itself is one card at a time. */
export const CARD_GRID = "grid list-none grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-7 p-0"

const COVER = "min-h-[88px] flex-1"
const KBD =
  "mx-0.5 inline-flex h-[30px] min-w-[30px] items-center justify-center rounded-lg border-2 border-brand-ink bg-white px-1.5 text-[13px] font-bold shadow-[2px_2px_0_var(--brand-ink)]"

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}

// Which hint to show is about how the person points, not how wide the screen
// is: a phone on its side and a tablet are wide and still have no arrow keys.
// Until they do anything, the screen's own report decides: a mouse or trackpad
// (a pointer that can hover) is taken to mean a keyboard is there too, and a
// touch screen on its own gets the swipe hint. Once they move a mouse, scroll
// a wheel, press an arrow key or touch the screen, that decides instead,
// because some touch-screen computers report no mouse while one is in use.
const BY_SCREEN = {
  keysBlock: "hidden [@media(hover:hover)_and_(pointer:fine)]:block",
  keysInline: "hidden [@media(hover:hover)_and_(pointer:fine)]:inline",
  swipe: "[@media(hover:hover)_and_(pointer:fine)]:hidden",
}
function hintClasses(input: "keys" | "touch" | null) {
  if (input === "keys") return { keysBlock: "block", keysInline: "inline", swipe: "hidden" }
  if (input === "touch") return { keysBlock: "hidden", keysInline: "hidden", swipe: "" }
  return BY_SCREEN
}

/**
 * The one discover feed: public trips and events, newest first.
 * /discover and the signed-in home's "discover" tab both render this.
 *
 * At every width it is a full-height feed, one card per screen, that snaps to
 * each card: a swipe on a touch screen; scroll, the arrow keys and enter with a keyboard,
 * where it sits in a single centred column.
 */
export function DiscoverFeed({ viewerId, className }: { viewerId: string | null; className?: string }) {
  const router = useRouter()
  const list = useRef<HTMLUListElement>(null)
  const [cards, setCards] = useState<DiscoverCardData[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<DiscoverFilter>("all")
  const [selected, setSelected] = useState(0)
  const [height, setHeight] = useState<number | null>(null)
  const hint = hintClasses(useInputKind())
  const [view, setView] = useDiscoverView(viewerId)
  // After a view switch, stay on the card that was on screen.
  const keep = useRef<number | null>(null)

  const load = useCallback(() => {
    let cancelled = false
    setCards(null)
    setFailed(false)
    fetchDiscoverCards()
      .then((rows) => !cancelled && setCards(rows))
      .catch(() => {
        if (cancelled) return
        setFailed(true)
        setCards([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Reload when the viewer changes, so "saved" matches who is looking.
  useEffect(() => load(), [load, viewerId])

  const shown = useMemo(() => filterCards(cards ?? [], filter), [cards, filter])
  const loading = cards === null

  // The phone feed fills what is left of the screen under whatever sits above it.
  useEffect(() => {
    const measure = () => {
      const el = list.current
      if (!el) return
      const top = el.getBoundingClientRect().top + window.scrollY
      setHeight(Math.max(420, Math.round(window.innerHeight - top)))
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [loading, shown.length])

  const slides = useCallback(() => [...(list.current?.querySelectorAll<HTMLElement>("li[data-slide]") ?? [])], [])

  const goTo = useCallback(
    (index: number, focus: boolean) => {
      const el = slides()[index]
      if (!el || !list.current) return
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      list.current.scrollTo({ top: el.offsetTop, behavior: smooth ? "smooth" : "auto" })
      if (focus) el.querySelector<HTMLElement>("[data-card-id]")?.focus({ preventScroll: true })
    },
    [slides],
  )

  // Back from a trip page: return to the card that was opened.
  useEffect(() => {
    if (loading) return
    const id = takeFeedPosition()
    if (!id) return
    const index = shown.findIndex((card) => card.id === id)
    if (index < 0) return
    setSelected(index)
    const el = slides()[index]
    if (el && list.current) list.current.scrollTop = el.offsetTop
    // Only on first load of the cards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  // The card on screen is the current one, however it got there.
  const onScroll = useCallback(() => {
    const top = list.current?.scrollTop ?? 0
    const all = slides()
    let nearest = 0
    all.forEach((el, i) => {
      if (Math.abs(el.offsetTop - top) < Math.abs(all[nearest].offsetTop - top)) nearest = i
    })
    setSelected(nearest)
  }, [slides])

  // Story 68b: count each card once per view when it is the one on screen.
  useEffect(() => {
    const card = shown[selected]
    if (card) logDiscoverViewEvent("card_seen", view, card.id)
  }, [shown, selected, view])

  const switchView = useCallback(
    (next: DiscoverView, at: number = selected) => {
      keep.current = at
      setView(next)
    },
    [selected, setView],
  )

  useEffect(() => {
    if (keep.current === null) return
    const at = keep.current
    keep.current = null
    setSelected(at)
    const el = slides()[at]
    if (el && list.current) list.current.scrollTop = el.offsetTop
  }, [view, slides])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A card with photos used ← or → to move between its own panels.
      if (event.defaultPrevented) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (shown.length === 0 || typing(event.target)) return
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
      if (step) {
        event.preventDefault()
        const next = moveSelection(selected, step, shown.length)
        setSelected(next)
        goTo(next, true)
        return
      }
      if (event.key === "Enter" && selected >= 0 && selected < shown.length) {
        // Enter on a link or button inside a card does that thing instead.
        const target = event.target as HTMLElement | null
        if (target && target !== document.body && !target.matches("[data-card-id]")) return
        event.preventDefault()
        rememberFeedPosition(shown[selected].id)
        router.push(tripPath(shown[selected]))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [shown, selected, goTo, router])

  const pickFilter = (value: DiscoverFilter) => {
    setFilter(value)
    setSelected(0)
    list.current?.scrollTo({ top: 0 })
  }

  const feedStyle = { "--feed-h": height ? `${height}px` : "70vh" } as React.CSSProperties
  const feedClass =
    "relative m-0 mx-auto flex h-[var(--feed-h)] w-full max-w-[480px] list-none snap-y snap-mandatory flex-col overflow-y-auto overscroll-contain p-0"
  const slideClass = "flex h-full flex-none snap-start flex-col pl-1 pr-2.5 pt-1"

  return (
    <div className={cn("flex flex-col gap-4 text-brand-ink", className)}>
      <ViewToggle view={view} onChange={(next) => switchView(next)} className="self-start" />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div role="group" aria-label="show" className="flex flex-wrap gap-2">
          {DISCOVER_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => pickFilter(option.value)}
              className={cn(
                "inline-flex h-11 items-center rounded-full border-2 border-brand-ink px-5 text-[15px] font-semibold",
                filter === option.value ? "bg-brand" : "bg-white hover:bg-brand-tint",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p data-hint="keys" className={cn("text-sm font-semibold leading-5", loading || shown.length > 0 ? hint.keysBlock : "hidden")}>
          one at a time. scroll, or use the <kbd className={KBD}>↑</kbd> <kbd className={KBD}>↓</kbd> arrow keys.{" "}
          <kbd className={KBD}>enter</kbd> opens one.
        </p>
      </div>

      {loading ? (
        <div role="status" aria-label="loading trips and events">
          <ul ref={list} style={feedStyle} className={cn(feedClass, "overflow-hidden")}>
            {[0].map((i) => (
              <li key={i} className={slideClass}>
                <DiscoverCardSkeleton coverClassName={COVER} className="min-h-0 flex-1" />
                <p className="flex h-11 flex-none items-center justify-center gap-2 text-sm font-semibold">
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
                  />
                  loading trips and events…
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-brand-ink px-5 py-6 text-center md:px-6 md:py-12">
          <div aria-hidden="true" className="flex gap-2">
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-dashed border-brand-ink text-[13px] font-bold"
              >
                {n}
              </span>
            ))}
          </div>
          <h2 className="font-display text-[26px] font-bold leading-[30px] md:text-[28px] md:leading-[34px]">
            {failed ? "couldn’t load discover" : emptyTitle(filter)}
          </h2>
          <p className="max-w-md text-[15px] leading-[22px] text-brand-muted md:text-base md:leading-6">
            {failed
              ? "something went wrong on our side. check again in a moment."
              : "no one has shared one here. make the first one and your friends can steal it."}
          </p>
          <StartLink className="bg-brand mt-1 flex h-14 w-full items-center justify-center rounded-full border-2 border-brand-ink px-8 font-display text-lg font-bold md:w-auto">
            start something
          </StartLink>
          <button type="button" onClick={load} className="min-h-[44px] text-[15px] font-semibold underline underline-offset-2">
            check again
          </button>
        </div>
      ) : (
        <ul ref={list} style={feedStyle} className={feedClass} onScroll={onScroll}>
          {shown.map((card, index) => (
            <li key={card.id} data-slide data-view={slideFor(view, card)} className={slideClass}>
              {/* Story 68b: one feed, two card presentations. "photos" leads with story 66's media card. */}
              {slideFor(view, card) === "media" ? (
                <MediaCard
                  card={card}
                  viewerId={viewerId}
                  onOpen={() => {
                    rememberFeedPosition(card.id)
                    logDiscoverViewEvent("card_opened", view, card.id)
                  }}
                  onSavedChange={(saved) => saved && logDiscoverViewEvent("card_saved", view, card.id)}
                  onSteal={() => logDiscoverViewEvent("discover_steal", view, card.id)}
                  active={index === selected}
                  near={Math.abs(index - selected) <= 1}
                  className="min-h-0 flex-1"
                />
              ) : (
                <DiscoverCard
                  card={card}
                  viewerId={viewerId}
                  onOpen={() => {
                    rememberFeedPosition(card.id)
                    logDiscoverViewEvent("card_opened", view, card.id)
                  }}
                  onSavedChange={(saved) => saved && logDiscoverViewEvent("card_saved", view, card.id)}
                  onSteal={() => logDiscoverViewEvent("discover_steal", view, card.id)}
                  onShowPhotos={view === "plans" ? () => switchView("photos", index) : undefined}
                  coverClassName={COVER}
                  compact
                  immersive
                  className="min-h-0 flex-1"
                />
              )}
              <p className="flex h-11 flex-none items-center justify-center gap-1.5 text-sm font-semibold">
                {index < shown.length - 1 ? (
                  <>
                    <ChevronUp className={cn("h-4 w-4", hint.swipe)} strokeWidth={2.5} aria-hidden="true" />
                    <span data-hint="swipe" className={hint.swipe}>
                      swipe up for the next one
                    </span>
                    <ChevronDown className={cn("h-4 w-4", hint.keysBlock)} strokeWidth={2.5} aria-hidden="true" />
                    <span data-hint="keys" className={hint.keysInline}>
                      scroll or press ↓ for the next one
                    </span>
                  </>
                ) : (
                  "that’s everything for now"
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
