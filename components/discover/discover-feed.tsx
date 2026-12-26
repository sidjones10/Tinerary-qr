"use client"

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Maximize } from "lucide-react"
import { StartLink } from "@/components/start/start-link"
import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { FullScreen } from "@/components/discover/full-screen"
import { PlaceChip, PlaceEndCard, PlanPlaceFooter, SwipeHint } from "@/components/discover/place-parts"
import { fetchDiscoverCards } from "@/lib/discover-data"
import { FEATURED_PARAM, featuredFirst, nearFirst } from "@/lib/first-screen"
import { cityFor, fetchOpening } from "@/lib/first-screen-data"
import { fetchHomepageFeatured } from "@/lib/homepage-data"
import { featuredCards } from "@/lib/homepage"
import { createClient } from "@/lib/supabase/client"
import type { PlaceKey } from "@/lib/place-key"
import { placeCount, placeFeed, placeFeedBySlug, placeLabel } from "@/lib/discover-place"
import { discoverHref, readDiscoverParams } from "@/lib/discover-url"
import { logDiscoverEvent, rememberDiscoverSteal } from "@/lib/discover-events"
import { fetchCardOrigins } from "@/lib/discover-origins"
import { placeKey, placeSlug } from "@/lib/place-key"
import { isIndexable, placePath } from "@/lib/seo"
import { DISCOVER_FILTERS, emptyTitle, filterCards, moveSelection, type DiscoverCardData, type DiscoverFilter } from "@/lib/discover"
import { rememberFeedPosition, takeFeedPosition } from "@/lib/feed-position"
import { tripPath } from "@/lib/trip-link"
import { cn } from "@/lib/utils"
import { useInputKind } from "@/hooks/use-input-kind"
import { useRememberedView } from "@/components/discover/use-discover-view"
import { parseView, VIEW_PARAM, withView, type DiscoverView } from "@/lib/discover-view"
import { logDiscoverViewEvent, startDiscoverVisit, visitId } from "@/lib/discover-view-events"
import { useSideSwipe } from "@/components/discover/use-side-swipe"
import { useHintSeen } from "@/components/discover/full-hint"
import {
  PLAN_PANEL_KEY,
  readFresh,
  standardStep,
  SWIPE_HINT_KEY,
  SWIPE_OPENED_KEY,
  swipeHintText,
  writeFresh,
  type PlaceSource,
  type SideStep,
} from "@/lib/side-swipe"

/** The grid is for the saved, liked and profile lists only; discover itself is one card at a time. */
export const CARD_GRID = "grid list-none grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-7 p-0"

// The cover gives up its room first, so "more [place] plans" fits under the actions on a phone.
const COVER = "min-h-[44px] flex-1"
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
  keysFlex: "hidden [@media(hover:hover)_and_(pointer:fine)]:flex",
  keysInline: "hidden [@media(hover:hover)_and_(pointer:fine)]:inline",
  swipe: "[@media(hover:hover)_and_(pointer:fine)]:hidden",
}
function hintClasses(input: "keys" | "touch" | null) {
  if (input === "keys") return { keysBlock: "block", keysFlex: "flex", keysInline: "inline", swipe: "hidden" }
  if (input === "touch") return { keysBlock: "hidden", keysFlex: "hidden", keysInline: "hidden", swipe: "" }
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
export function DiscoverFeed(props: { viewerId: string | null; className?: string }) {
  // The feed reads ?place= from the link; the page around it can still be built ahead of time.
  return (
    <Suspense fallback={null}>
      <Feed {...props} />
    </Suspense>
  )
}

// Story 88: only the card on screen and this many either side are drawn. The
// rest keep an empty slot of the same height, so the feed scrolls the same
// distance and a phone is never asked to lay out 200 cards at once. Being
// drawn also fetches a card's first photo, two cards before it is needed.
const DRAWN_EITHER_SIDE = 2
const PLACE_RETURN_KEY = "discover_place_return_to"

/**
 * Story 67, the discover loop: scrolling moves through plans from every
 * place; going into a plan (a sideways swipe, →, or "more [place] plans")
 * turns scrolling into that place only, until the visitor leaves (the chip's
 * ×, back, escape, ←, or a swipe the other way). The place is in the link.
 */
function Feed({ viewerId, className }: { viewerId: string | null; className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams()
  const params = readDiscoverParams(search)
  const list = useRef<HTMLUListElement>(null)
  const [cards, setCards] = useState<DiscoverCardData[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<DiscoverFilter>("all")
  const [selected, setSelected] = useState(0)
  const [top, setTop] = useState<number | null>(null)
  const [origins, setOrigins] = useState<Record<string, { id: string; slug: string | null }>>({})
  const inputKind = useInputKind()
  const hint = hintClasses(inputKind)
  // Story 101: full screen is in the link (?view=full), so a refresh keeps it
  // and the back button leaves it. Standard is the default.
  const full = search.get(VIEW_PARAM) === "full"
  const view: DiscoverView = full ? "full" : "standard"
  const { remembered, remember } = useRememberedView(viewerId)
  // Story 119: opened from a featured plan on the homepage, on that card.
  const featured = search.get(FEATURED_PARAM)
  // Story 119: when discover opens in full screen, a signed-in person's first
  // card is a plan for their city. Kept for the whole visit, so the order
  // doesn't change under them; opening full screen later stays on their card.
  const [startedFull, setStartedFull] = useState(full)
  const [city, setCity] = useState<PlaceKey | null>(null)
  const fullButton = useRef<HTMLButtonElement>(null)
  // Set when this page pushed the full-screen entry, so leaving can go back to it.
  const pushedFull = useRef(false)
  // A place opened inside full screen sits above that entry in history.
  const placeInFull = useRef(false)
  // Set when this page pushed the place-mode entry, so leaving can go back to it.
  const pushedPlace = useRef(false)
  // Story 107: the plan whose row opens on its plan card in full screen (the
  // one a place was entered from, or the one a swipe opened, on the way back).
  const [planPanelFor, setPlanPanelFor] = useState<string | null>(null)
  useEffect(() => {
    let store: Storage | null = null
    try {
      store = sessionStorage
    } catch {
      // ignore
    }
    const id = readFresh(store, PLAN_PANEL_KEY)
    if (id) setPlanPanelFor(id)
    try {
      store?.removeItem(PLAN_PANEL_KEY)
    } catch {
      // ignore
    }
  }, [])

  const load = useCallback(() => {
    let cancelled = false
    setCards(null)
    setFailed(false)
    // Every plan on discover is loaded, so place mode can count and list a
    // place's plans in the ranked order (discover_cards caps this at 200).
    Promise.all([
      fetchDiscoverCards(200),
      viewerId && !featured ? fetchOpening().then((opening) => cityFor(opening)?.key ?? null) : null,
      featured ? fetchHomepageFeatured(createClient()).then((found) => featuredCards(found).map((card) => card.id)) : ([] as string[]),
    ])
      .then(([ranked, theirCity, lead]) => {
        if (cancelled) return
        const rows = featured ? featuredFirst(ranked, lead.includes(featured) ? lead : [featured]) : ranked
        setCity(theirCity)
        setCards(rows)
        if (featured) setSelected(Math.max(0, rows.findIndex((row) => row.id === featured)))
        fetchCardOrigins(rows.map((row) => row.id)).then((found) => !cancelled && setOrigins(found))
      })
      .catch(() => {
        if (cancelled) return
        setFailed(true)
        setCards([])
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerId])

  // Reload when the viewer changes, so "saved" matches who is looking.
  useEffect(() => load(), [load, viewerId])

  // Place mode: the plan entered from, then other plans for its place.
  const placeCards = useMemo(() => {
    if (!cards || !params.place) return null
    const fromCard = params.from ? cards.find((card) => card.id === params.from) : undefined
    const list =
      fromCard && placeSlug(placeKey(fromCard.location)) === params.place
        ? placeFeed(cards, fromCard.id, filter)
        : placeFeedBySlug(cards, params.place, filter)
    return list.length > 0 ? list : null
  }, [cards, params.place, params.from, filter])
  const inPlace = placeCards !== null
  const place = inPlace
    ? {
        label: placeLabel(placeCards[0]),
        key: placeKey(placeCards[0].location)?.town ?? params.place,
        // Story 105: the place's own page, when a plan here can be found by search engines.
        pageHref: placeCards.some((c) => isIndexable({ title: c.title, location: c.location, stopCount: c.stopCount, listed: true }))
          ? placePath(placeSlug(placeKey(placeCards[0].location)))
          : null,
      }
    : null
  const near = useMemo(() => nearFirst(filterCards(cards ?? [], filter), startedFull ? city : null, viewerId), [cards, filter, startedFull, city, viewerId])
  const everything = near.cards
  // Story 93: in photos view, plans with no cover photo sit after the ones that have one.
  const shown = useMemo(() => placeCards ?? everything, [placeCards, everything])
  // In place mode the end card ("that’s every … plan") is one more stop.
  const total = shown.length + (inPlace ? 1 : 0)
  const loading = cards === null

  // The phone feed fills what is left of the screen under whatever sits above it.
  useEffect(() => {
    const measure = () => {
      const el = list.current
      if (!el) return
      // Only where the feed starts is measured. The screen's height comes from
      // CSS (svh), so a phone's address bar sliding away never resizes the feed
      // in the middle of a swipe.
      setTop(Math.round(el.getBoundingClientRect().top + window.scrollY))
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [loading, shown.length, inPlace, full])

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
  // Every slide is exactly as tall as the feed, so this is one division, at
  // most once a frame: nothing is measured while a finger is moving the feed.
  const frame = useRef(0)
  const onScroll = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const el = list.current
      if (!el || !(el.clientHeight > 0)) return
      const count = el.querySelectorAll("li[data-slide]").length
      setSelected(Math.min(Math.max(0, count - 1), Math.max(0, Math.round(el.scrollTop / el.clientHeight))))
    })
  }, [])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  // Story 68b: count each card once per view when it is the one on screen.
  useEffect(() => {
    const card = shown[selected]
    if (card) logDiscoverViewEvent("card_seen", view, card.id)
  }, [shown, selected, view])

  /** Into place mode from this plan: one history entry, however many plans follow. */
  const enterPlace = useCallback(
    (card: DiscoverCardData, source: PlaceSource) => {
      if (!cards || placeCount(cards, card) < 2) return
      const key = placeKey(card.location)
      if (!key) return
      if (inPlace) {
        // Already in this place: "more [place] plans" just moves on.
        const next = moveSelection(selected, 1, total)
        setSelected(next)
        goTo(next, false)
        return
      }
      try {
        sessionStorage.setItem(PLACE_RETURN_KEY, card.id)
      } catch {
        // Storage can be unavailable; they come back to the top instead.
      }
      pushedPlace.current = true
      if (full) {
        placeInFull.current = true
        // Story 107: in full screen the place opens on this plan's plan card.
        setPlanPanelFor(card.id)
      }
      logDiscoverEvent("place_mode_entered", card.id, key.town, view, visitId(), source)
      router.push(discoverHref(pathname, search, { place: placeSlug(key), from: card.id }), { scroll: false })
    },
    [cards, inPlace, selected, total, goTo, router, pathname, search, full, view],
  )

  /**
   * Story 107: the last step of a swipe (or →) opens the plan's page. Back
   * (or a swipe right there) returns here, on the same card, and in full
   * screen on its plan card.
   */
  const openPlan = useCallback(
    (card: DiscoverCardData, source: "swipe" | "key") => {
      rememberFeedPosition(card.id)
      let store: Storage | null = null
      try {
        store = sessionStorage
      } catch {
        // ignore
      }
      if (full) writeFresh(store, PLAN_PANEL_KEY, card.id)
      writeFresh(store, SWIPE_OPENED_KEY, tripPath(card))
      logDiscoverViewEvent("card_opened", view, card.id, source)
      router.push(tripPath(card))
    },
    [full, view, router],
  )



  /** Back to the everything feed, at the card they left. */
  const leavePlace = useCallback(() => {
    if (!inPlace) return
    placeInFull.current = false
    if (pushedPlace.current) {
      pushedPlace.current = false
      router.back()
      return
    }
    router.replace(discoverHref(pathname, search, { place: null }), { scroll: false })
  }, [inPlace, router, pathname, search])

  /** One step of story 107, from a swipe or an arrow key. */
  const takeStep = useCallback(
    (card: DiscoverCardData | undefined, step: SideStep, source: "swipe" | "key") => {
      if (step === "leave_place") leavePlace()
      else if (!card) return
      else if (step === "enter_place") enterPlace(card, source)
      else openPlan(card, source)
    },
    [enterPlace, openPlan, leavePlace],
  )

  // Whenever place mode starts or ends (a tap, the back button, a link), start
  // at the right card: the top of the place, or the card they left.
  const wasInPlace = useRef<boolean | null>(null)
  useLayoutEffect(() => {
    if (loading) return
    const before = wasInPlace.current
    wasInPlace.current = inPlace
    if (before === null || before === inPlace) return
    let index = 0
    if (!inPlace) {
      pushedPlace.current = false
      let back: string | null = null
      try {
        back = sessionStorage.getItem(PLACE_RETURN_KEY)
        sessionStorage.removeItem(PLACE_RETURN_KEY)
      } catch {
        // ignore
      }
      index = Math.max(0, shown.findIndex((card) => card.id === back))
    }
    setSelected(index)
    // The new list is already drawn by the time this runs.
    const el = slides()[index]
    if (el && list.current) list.current.scrollTop = el.offsetTop
    // Only when place mode starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPlace, loading])

  // Each plan looked at inside place mode (not the one entered from) is counted once.
  const viewed = useRef(new Set<string>())
  useEffect(() => {
    if (!place || selected <= 0) return
    const card = shown[selected]
    if (!card || viewed.current.has(`${place.key}:${card.id}`)) return
    viewed.current.add(`${place.key}:${card.id}`)
    logDiscoverEvent("place_plan_viewed", card.id, place.key)
  }, [place, selected, shown])

  /** Story 101: into full screen, on this plan (or the one on screen). */
  const enterFull = useCallback(
    (index?: number) => {
      if (index !== undefined) setSelected(index)
      pushedFull.current = true
      placeInFull.current = false
      router.push(`${pathname}${withView(search.toString(), "full")}`, { scroll: false })
    },
    [router, pathname, search],
  )

  /** Out of full screen, back to the standard feed on the same plan. A place stays open. */
  const leaveFull = useCallback(() => {
    if (pushedFull.current && !placeInFull.current) {
      pushedFull.current = false
      router.back()
      return
    }
    pushedFull.current = false
    router.replace(`${pathname}${withView(search.toString(), "standard")}`, { scroll: false })
  }, [router, pathname, search])

  // However full screen starts or ends (the button, a cover tap, ×, escape,
  // back, a pull), remember it as this person's choice and count it.
  const wasFull = useRef<boolean | null>(null)
  useLayoutEffect(() => {
    const before = wasFull.current
    wasFull.current = full
    if (before === null || before === full) return
    remember(full ? "full" : "standard")
    if (full) {
      logDiscoverViewEvent("full_screen_entered", "full", null)
      return
    }
    pushedFull.current = false
    placeInFull.current = false
    // Back on the standard feed, at the plan that was on screen.
    const el = slides()[selected]
    if (el && list.current) list.current.scrollTop = el.offsetTop
    fullButton.current?.focus({ preventScroll: true })
    // Only when full screen starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full])

  // The link says nothing: open the way this person last chose. Counted as the visit's start.
  const decided = useRef(false)
  useEffect(() => {
    if (decided.current || remembered === null) return
    decided.current = true
    const fromLink = parseView(search.get(VIEW_PARAM))
    if (!fromLink && remembered === "full") {
      wasFull.current = true
      setStartedFull(true)
      router.replace(`${pathname}${withView(search.toString(), "full")}`, { scroll: false })
    }
    startDiscoverVisit(fromLink ?? remembered)
    // Once, when the remembered choice is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remembered])

  // Story 107: how many other plans share a card's place.
  const othersFor = useCallback((card: DiscoverCardData) => (cards ? Math.max(0, placeCount(cards, card) - 1) : 0), [cards])
  const cardAt = (target: HTMLElement) => {
    const id = target.closest<HTMLElement>("li[data-plan]")?.dataset.plan
    return id ? shown.find((card) => card.id === id) : undefined
  }
  // Story 107: a swipe left on a card enters its place, then opens the plan; right goes back.
  const swipe = useSideSwipe({
    canStart: (target) => !!target.closest("[data-card-id]") && !target.closest("[data-panels]"),
    decide: (dir, target) => {
      const card = cardAt(target)
      return card ? standardStep(dir, { inPlace, others: othersFor(card) }) : null
    },
    mover: (target) => target.closest<HTMLElement>("[data-card-id]"),
    onStep: (step, target) => takeStep(cardAt(target), step, "swipe"),
  })

  const step = (delta: number) => {
    const next = moveSelection(selected, delta, total)
    setSelected(next)
    goTo(next, true)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Full screen has its own keys.
      if (full) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
      if (shown.length === 0 || typing(event.target)) return
      if (event.key === "Escape" && inPlace) {
        event.preventDefault()
        leavePlace()
        return
      }
      // Story 107, sideways as a swipe does: → into the plan's place, then
      // open the plan; ← back out of the place.
      const dir = { ArrowRight: "left", ArrowLeft: "right" } as const
      const side = dir[event.key as keyof typeof dir]
      if (side) {
        const card = shown[selected]
        const step = card ? standardStep(side, { inPlace, others: othersFor(card) }) : side === "right" && inPlace ? "leave_place" : null
        if (!step) return
        event.preventDefault()
        takeStep(card, step, "key")
        return
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (step) {
        event.preventDefault()
        const next = moveSelection(selected, step, total)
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
  }, [shown, total, selected, goTo, router, inPlace, leavePlace, takeStep, othersFor, full])

  const footerFor = (card: DiscoverCardData, index: number) => {
    const label = placeLabel(card)
    // In place mode: how many plans are still below this one. Elsewhere: every other plan there.
    const others = !label ? null : inPlace ? shown.length - 1 - index || null : Math.max(0, (cards ? placeCount(cards, card) : 0) - 1)
    return <PlanPlaceFooter label={label} others={others} onMore={() => enterPlace(card, "button")} original={origins[card.id] ?? null} />
  }

  // Whether → does anything on the card on screen: photo panels to move
  // through, or more plans for its place. (In place mode → is already spent.)
  const current = shown[selected]
  const morePlace = current && cards ? Math.max(0, placeCount(cards, current) - 1) : 0
  const sideways = !inPlace && !!current && morePlace > 0
  const sidewaysText = "for more from that place"

  // Story 107: the first time on a touch screen, a small hint on the first
  // card whose place has more plans. Once per person, ever.
  const swipeHint = useHintSeen(SWIPE_HINT_KEY, viewerId)
  const [hintCard, setHintCard] = useState<string | null>(null)
  useEffect(() => {
    if (inputKind !== "touch" || swipeHint.seen !== false || inPlace || loading || hintCard) return
    const card = shown[selected]
    if (!card || othersFor(card) <= 0 || !placeLabel(card)) return
    setHintCard(card.id)
    swipeHint.markSeen()
  }, [inputKind, swipeHint, inPlace, loading, hintCard, shown, selected, othersFor])
  useEffect(() => {
    if (!hintCard) return
    const timer = window.setTimeout(() => setHintCard(null), 6000)
    return () => window.clearTimeout(timer)
  }, [hintCard])
  const hintFor = (card: DiscoverCardData) => (hintCard === card.id && !inPlace ? swipeHintText(placeLabel(card)) : null)

  const pickFilter = (value: DiscoverFilter) => {
    setFilter(value)
    setSelected(0)
    list.current?.scrollTo({ top: 0 })
  }

  const feedStyle = { "--feed-top": `${top ?? 260}px` } as React.CSSProperties
  const feedClass =
    "relative m-0 mx-auto flex h-[max(420px,calc(100svh_-_var(--feed-top)))] w-full max-w-[480px] list-none snap-y snap-mandatory flex-col overflow-y-auto overscroll-contain p-0 motion-reduce:scroll-auto"
  // snap-always: however hard the flick, the feed stops on the very next card.
  const slideClass = "flex h-full flex-none snap-start snap-always flex-col pl-1 pr-2.5 pt-1"
  const control =
    "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-4 py-1.5 text-left text-sm font-semibold hover:bg-brand-tint disabled:opacity-40"

  if (full) {
    return (
      <FullScreen
        cards={shown}
        loading={loading}
        place={place}
        othersForPlace={(card, index) => (inPlace ? Math.max(0, shown.length - 1 - index) : Math.max(0, (cards ? placeCount(cards, card) : 0) - 1))}
        selected={selected}
        onSelect={setSelected}
        onLeave={leaveFull}
        onEnterPlace={enterPlace}
        enteredFrom={inPlace ? (placeCards?.[0]?.id ?? null) : null}
        planPanelFor={planPanelFor}
        nearId={inPlace ? null : near.nearId}
        onStep={(card, step, source) => takeStep(card, step, source)}
        swipeHint={(card) => hintFor(card)}
        onLeavePlace={leavePlace}
        onOpen={(card) => {
          rememberFeedPosition(card.id)
          logDiscoverViewEvent("card_opened", "full", card.id)
        }}
        onSaved={(card) => logDiscoverViewEvent("card_saved", "full", card.id)}
        onSteal={(card) => rememberDiscoverSteal(card.id, place?.key ?? null, "full", visitId())}
        viewerId={viewerId}
        inputKind={inputKind}
      />
    )
  }

  return (
    <div className={cn("flex flex-col gap-4 text-brand-ink", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {/* In place mode the place chip takes the filters' spot; the filter still applies. */}
        {place ? (
          <PlaceChip label={place.label} count={shown.length} onLeave={leavePlace} />
        ) : (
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
        )}
        {/* Story 101: above the first card, and still here after scrolling (the feed
            scrolls under this row, the row doesn't move). */}
        {(loading || shown.length > 0) && (
          <button
            ref={fullButton}
            type="button"
            onClick={() => enterFull()}
            disabled={loading}
            className="inline-flex h-11 flex-none items-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 text-[15px] font-bold shadow-[3px_3px_0_var(--brand-ink)] hover:bg-brand-tint disabled:opacity-50"
          >
            <Maximize className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
            full screen
          </button>
        )}
        </div>
        <p data-hint="keys" className={cn("text-sm font-semibold leading-5", loading || shown.length > 0 ? hint.keysBlock : "hidden")}>
          one at a time. scroll, or use the <kbd className={KBD}>↑</kbd> <kbd className={KBD}>↓</kbd> arrow keys.{" "}
          <kbd className={KBD}>enter</kbd> opens one.
          {/* Story 93: → only where it does something on the card on screen. */}
          {sideways && (
            <>
              {" "}
              <kbd className={KBD}>→</kbd> {sidewaysText}.
            </>
          )}
          {/* Story 107: in a place, → opens the plan on screen. */}
          {inPlace && current && (
            <>
              {" "}
              <kbd className={KBD}>→</kbd> opens it.
            </>
          )}
          {inPlace && (
            <>
              {" "}
              <kbd className={KBD}>esc</kbd> leaves this place.
            </>
          )}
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
        <div className="relative mx-auto w-full max-w-[480px]">
        <ul ref={list} data-feed style={feedStyle} className={feedClass} onScroll={onScroll} {...swipe}>
          {shown.map((card, index) => {
            if (Math.abs(index - selected) > DRAWN_EITHER_SIDE) {
              return <li key={card.id} data-slide data-plan={card.id} data-title={card.title} aria-hidden="true" className={cn(slideClass, "relative")} />
            }
            return (
            <li key={card.id} data-slide data-plan={card.id} data-title={card.title} className={cn(slideClass, "relative")}>
              {/* Story 101: the live card as it is. On a phone its cover photo opens full screen. */}
              <DiscoverCard
                card={card}
                viewerId={viewerId}
                onOpen={() => {
                  rememberFeedPosition(card.id)
                  logDiscoverViewEvent("card_opened", view, card.id)
                }}
                onSavedChange={(saved) => saved && logDiscoverViewEvent("card_saved", view, card.id)}
                onSteal={() => rememberDiscoverSteal(card.id, place?.key ?? null, view, visitId())}
                onCoverTap={inputKind === "touch" ? () => enterFull(index) : undefined}
                footer={footerFor(card, index)}
                coverClassName={COVER}
                compact
                immersive
                // No overscroll-contain: a card taller than its slot (largest text) scrolls
                // to its end and then hands the next swipe back to the feed.
                className="min-h-0 flex-1 overflow-y-auto"
              />
              {hintFor(card) && <SwipeHint text={hintFor(card)!} />}
              <p className="flex h-11 flex-none items-center justify-center gap-1.5 text-sm font-semibold">
                {index < shown.length - 1 || inPlace ? (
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
            )
          })}
          {place && (
            <li data-slide className={slideClass}>
              <PlaceEndCard label={place.label} count={shown.length} onLeave={leavePlace} pageHref={place.pageHref} className="min-h-0 flex-1" />
            </li>
          )}
        </ul>
        {/* Beside the feed on a wide screen with a keyboard: both directions as buttons.
            Story 93: never wider than the room beside the card, so nothing is cut off at 1024. */}
        <div
          data-side-controls
          className="absolute left-full top-1/2 ml-6 hidden w-[calc((100vw-480px)/2-48px)] max-w-[280px] -translate-y-1/2 lg:block"
        >
          <div role="group" aria-label="move through discover" className={cn("flex-col items-start gap-2", hint.keysFlex)}>
            <button type="button" className={control} onClick={() => step(-1)} disabled={selected <= 0}>
              <ChevronUp className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
              previous plan
            </button>
            <button type="button" className={control} onClick={() => step(1)} disabled={selected >= total - 1}>
              <ChevronDown className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
              next plan
            </button>
            {inPlace ? (
              <button type="button" className={control} onClick={leavePlace}>
                <ArrowLeft className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
                back to everything
              </button>
            ) : (
              shown[selected] &&
              cards &&
              placeCount(cards, shown[selected]) > 1 && (
                <button type="button" className={control} onClick={() => enterPlace(shown[selected], "button")}>
                  into this plan’s place
                  <ArrowRight className="h-4 w-4 flex-none" strokeWidth={2.5} aria-hidden="true" />
                </button>
              )
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  )
}

