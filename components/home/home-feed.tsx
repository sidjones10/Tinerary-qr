"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { MediaCard } from "@/components/discover/media-card"
import type { DiscoverCardData } from "@/lib/discover"
import { fetchDiscoverCards, fetchFollowingCards } from "@/lib/discover-data"
import { FEED_STEP, feedSub, HOME_COPY, notFollowedYet, type HomeFeedTab } from "@/lib/home"
import { cn } from "@/lib/utils"
import { ViewToggle } from "@/components/discover/view-toggle"
import { useDiscoverView } from "@/components/discover/use-discover-view"
import { slideFor } from "@/lib/discover-view"
import { logDiscoverViewEvent } from "@/lib/discover-view-events"
import { rememberDiscoverSteal } from "@/lib/discover-events"

const TABS: HomeFeedTab[] = ["following", "discover"]
const GRID = "m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2"

interface Loaded {
  following: number
  cards: Record<HomeFeedTab, DiscoverCardData[]>
}

/**
 * "steal something next": the following feed and the discover feed behind
 * two tabs, both drawn with the discover card.
 */
export function HomeFeed({ userId, className }: { userId: string; className?: string }) {
  const [tab, setTab] = useState<HomeFeedTab>("following")
  const [data, setData] = useState<Loaded | null>(null)
  const [shown, setShown] = useState(FEED_STEP)
  // Story 68b: the discover tab offers the same two views as /discover.
  const [view, setView] = useDiscoverView(userId)

  useEffect(() => {
    let cancelled = false
    setData(null)
    Promise.all([
      fetchFollowingCards(userId).catch(() => ({ following: 0, authors: [] as string[], cards: [] as DiscoverCardData[] })),
      fetchDiscoverCards().catch(() => [] as DiscoverCardData[]),
    ]).then(([following, discover]) => {
      if (cancelled) return
      setData({
        following: following.following,
        cards: { following: following.cards, discover: notFollowedYet(discover, userId, following.authors) },
      })
      // Someone following no one yet starts on discover, where there is something to see.
      if (following.cards.length === 0) setTab("discover")
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  const pick = (next: HomeFeedTab) => {
    setTab(next)
    setShown(FEED_STEP)
  }

  const cards = data?.cards[tab] ?? []
  const visible = cards.slice(0, shown)

  // Story 68b: a discover card counts as seen once half of it is on screen.
  useEffect(() => {
    if (tab !== "discover" || !data || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.cardId
          if (entry.isIntersecting && id) logDiscoverViewEvent("card_seen", view, id)
        }
      },
      { threshold: 0.5 },
    )
    document.querySelectorAll<HTMLElement>("#steal li[id^='home-card-'] [data-card-id]").forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [tab, data, view, shown])

  return (
    <section id="steal" aria-labelledby="home-steal" className={cn("flex scroll-mt-20 flex-col gap-3", className)}>
      <div>
        <h2 id="home-steal" className="font-display text-[22px] font-bold leading-7">
          steal something next
        </h2>
        <p className="text-sm leading-5 text-brand-muted">{feedSub(tab)}</p>
      </div>
      <div role="group" aria-label="show" className="grid max-w-[360px] grid-cols-2 gap-2">
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => pick(value)}
            className={cn(
              "inline-flex h-11 items-center justify-center rounded-full border-2 border-brand-ink text-[15px] font-semibold",
              tab === value ? "bg-brand" : "bg-white hover:bg-brand-tint",
            )}
          >
            {value}
          </button>
        ))}
      </div>
      {tab === "discover" && <ViewToggle view={view} onChange={setView} className="self-start" />}

      {!data ? (
        <div role="status" className="flex flex-col gap-3.5">
          <p className="flex items-center gap-2.5 text-[15px] font-semibold">
            <span
              aria-hidden="true"
              className="h-[18px] w-[18px] flex-none animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
            />
            {HOME_COPY.loadingFeed}
          </p>
          <div aria-hidden="true" className={GRID}>
            {Array.from({ length: FEED_STEP }, (_, i) => (
              <DiscoverCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : cards.length === 0 ? (
        <div className="flex flex-col items-start gap-1 rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] px-5 py-[18px]">
          {tab === "following" ? (
            <>
              <p className="font-display text-lg font-bold leading-6">
                {data.following === 0 ? "you’re not following anyone yet" : "nothing new from them yet"}
              </p>
              <p className="text-sm leading-5 text-brand-muted">
                {data.following === 0
                  ? "open a trip or event you like in discover and follow whoever made it. what they make next lands here."
                  : "the people you follow haven’t shared a trip or event yet. what they make next lands here."}
              </p>
              <button
                type="button"
                onClick={() => pick("discover")}
                className="mt-2 inline-flex h-11 items-center rounded-full border-2 border-brand-ink bg-white px-5 text-sm font-semibold hover:bg-brand-tint"
              >
                go to discover
              </button>
            </>
          ) : (
            <>
              <p className="font-display text-lg font-bold leading-6">nothing new to steal yet</p>
              <p className="text-sm leading-5 text-brand-muted">
                no one you don’t follow has shared a trip or event. check back soon.
              </p>
            </>
          )}
        </div>
      ) : (
        <>
          <ul className={GRID}>
            {visible.map((card) => {
              const discover = tab === "discover"
              const log = discover ? (event: Parameters<typeof logDiscoverViewEvent>[0]) => logDiscoverViewEvent(event, view, card.id) : null
              const shared = {
                card,
                viewerId: userId,
                headingLevel: "h3" as const,
                onOpen: log ? () => log("card_opened") : undefined,
                onSavedChange: log ? (saved: boolean) => void (saved && log("card_saved")) : undefined,
                onSteal: discover ? () => rememberDiscoverSteal(card.id, null, view) : undefined,
                className: "w-full",
              }
              // Story 68b: the following tab keeps story 66's behaviour; the discover tab follows the view.
              const media = discover ? slideFor(view, card) === "media" : !!card.coverMedia?.length
              return (
                <li key={card.id} id={`home-card-${card.id}`} data-view={media ? "media" : "plan"} className="flex min-w-0 scroll-mt-20">
                  {media ? (
                    <MediaCard {...shared} />
                  ) : (
                    <DiscoverCard
                      {...shared}
                      onShowPhotos={
                        discover && view === "plans"
                          ? () => {
                              setView("photos")
                              requestAnimationFrame(() => document.getElementById(`home-card-${card.id}`)?.scrollIntoView({ block: "start" }))
                            }
                          : undefined
                      }
                    />
                  )}
                </li>
              )
            })}
          </ul>
          {shown < cards.length ? (
            <button
              type="button"
              onClick={() => setShown((n) => n + FEED_STEP * 2)}
              className="mx-auto min-h-[44px] px-3 text-[15px] font-semibold underline underline-offset-[3px]"
            >
              show more
            </button>
          ) : (
            tab === "discover" && (
              <Link href="/discover" className="mx-auto inline-flex min-h-[44px] items-center px-3 text-[15px] font-semibold underline underline-offset-[3px]">
                see all of discover
              </Link>
            )
          )}
        </>
      )}
    </section>
  )
}
