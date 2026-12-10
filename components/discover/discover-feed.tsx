"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronUp } from "lucide-react"
import { StartLink } from "@/components/start/start-link"
import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { fetchDiscoverCards } from "@/lib/discover-data"
import { DISCOVER_FILTERS, emptyTitle, filterCards, moveSelection, type DiscoverCardData, type DiscoverFilter } from "@/lib/discover"
import { rememberFeedPosition, takeFeedPosition } from "@/lib/feed-position"
import { tripPath } from "@/lib/trip-link"
import { cn } from "@/lib/utils"

/** From this width up the feed is a grid; below it, one card per swipe. */
const GRID_QUERY = "(min-width: 768px)"

/** Shared with the saved, liked and following lists so every grid matches. */
export const CARD_GRID = "grid list-none grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-7 p-0"

const COVER = "min-h-[88px] flex-1 md:h-[104px] md:flex-none"
const KBD =
  "mx-0.5 inline-flex h-[30px] min-w-[30px] items-center justify-center rounded-lg border-2 border-brand-ink bg-white px-1.5 text-[13px] font-bold shadow-[2px_2px_0_#1F1420]"

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}

/**
 * The one discover feed: public trips and events marked "show on discover".
 * /discover and the signed-in home's "discover" tab both render this.
 *
 * On a phone it is a full-height feed, one card per swipe. From tablet width
 * it is a grid where the arrow keys move between cards and enter opens one.
 */
export function DiscoverFeed({ viewerId, className }: { viewerId: string | null; className?: string }) {
  const router = useRouter()
  const list = useRef<HTMLUListElement>(null)
  const [cards, setCards] = useState<DiscoverCardData[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<DiscoverFilter>("all")
  const [selected, setSelected] = useState(-1)
  const [height, setHeight] = useState<number | null>(null)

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

  // Back from a trip page: return to the card that was opened.
  useEffect(() => {
    if (loading) return
    const id = takeFeedPosition()
    if (!id) return
    const index = shown.findIndex((card) => card.id === id)
    if (index < 0) return
    const grid = window.matchMedia(GRID_QUERY).matches
    if (grid) setSelected(index)
    list.current?.querySelector<HTMLElement>(`[data-card-id="${id}"]`)?.scrollIntoView({ block: grid ? "center" : "start" })
    // Only on first load of the cards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  const focusCard = useCallback((index: number) => {
    const el = list.current?.querySelectorAll<HTMLElement>("[data-card-id]")[index]
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (shown.length === 0 || typing(event.target) || !window.matchMedia(GRID_QUERY).matches) return
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault()
        const next = moveSelection(selected, event.key === "ArrowRight" ? 1 : -1, shown.length)
        setSelected(next)
        focusCard(next)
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
  }, [shown, selected, focusCard, router])

  const pickFilter = (value: DiscoverFilter) => {
    setFilter(value)
    setSelected(-1)
    list.current?.scrollTo({ top: 0 })
  }

  const feedStyle = { "--feed-h": height ? `${height}px` : "70vh" } as React.CSSProperties
  const feedClass =
    "relative m-0 flex h-[var(--feed-h)] list-none snap-y snap-mandatory flex-col overflow-y-auto overscroll-contain p-0 pr-1.5 md:h-auto md:snap-none md:overflow-visible md:pr-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] md:gap-7"
  const slideClass = "flex min-h-[calc(100%-18px)] flex-none snap-start flex-col md:min-h-0"

  return (
    <div className={cn("flex flex-col gap-4 text-brand-ink md:gap-6", className)}>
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
        <p className={cn("hidden text-sm font-semibold leading-5", (loading || shown.length > 0) && "md:block")}>
          scroll for more, or use the <kbd className={KBD}>←</kbd> <kbd className={KBD}>→</kbd> arrow keys to move between
          cards. <kbd className={KBD}>enter</kbd> opens one.
        </p>
      </div>

      {loading ? (
        <div role="status" aria-label="loading plans">
          <p className="mb-4 hidden text-base font-semibold md:block">loading plans…</p>
          <ul ref={list} style={feedStyle} className={cn(feedClass, "overflow-hidden")}>
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className={cn(slideClass, i > 0 && "hidden md:flex")}>
                <DiscoverCardSkeleton coverClassName={COVER} className="flex-1" />
                <p className="flex h-11 flex-none items-center justify-center gap-2 text-sm font-semibold md:hidden">
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
                  />
                  loading plans…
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
        <ul ref={list} style={feedStyle} className={feedClass}>
          {shown.map((card, index) => (
            <li key={card.id} className={slideClass}>
              <DiscoverCard
                card={card}
                viewerId={viewerId}
                selected={selected === index}
                onSelect={() => setSelected(index)}
                onOpen={() => rememberFeedPosition(card.id)}
                coverClassName={COVER}
                compact
                className="flex-1 md:flex-none"
              />
              <p className="flex h-11 flex-none items-center justify-center gap-1.5 text-sm font-semibold md:hidden">
                {index < shown.length - 1 ? (
                  <>
                    <ChevronUp className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                    swipe up for the next one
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
