"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ArrowRight, MapPin, Plus, Search, X } from "lucide-react"
import { CardList, CardListSkeleton } from "@/components/discover/card-list"
import { SpecialDeals } from "@/components/special-deals"
import { StartLink } from "@/components/start/start-link"
import type { DiscoverCardData } from "@/lib/discover"
import { fetchCardsByIds } from "@/lib/discover-data"
import {
  EXPLORE_COPY,
  countWords,
  interestBySlug,
  interestTrips,
  interestsWithTrips,
  placeTrips,
  popularPlaces,
  resultsTitle,
  searchTrips,
  type ExploreTrip,
} from "@/lib/explore"
import { fetchExploreTrips } from "@/lib/explore-data"
import { placeKey, placeSlug } from "@/lib/place-key"
import { placePages, placePath } from "@/lib/seo"
import { DEALS_ENABLED } from "@/lib/phase2"

const SECTION_TITLE = "font-display text-[22px] font-bold leading-7 md:text-[26px] md:leading-8"
const TILE =
  "flex min-h-[64px] items-center justify-between gap-3 rounded-[18px] border-2 border-brand-ink bg-white px-4 py-3 text-brand-ink no-underline shadow-[3px_3px_0_var(--brand-ink)] hover:bg-brand-tint"
const TILE_GRID = "m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3"
/** A grid shows this many cards; a narrower search finds the rest. */
const MAX_CARDS = 60

function Empty({ failed, onRetry }: { failed?: boolean; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-brand-ink px-5 py-8 text-center md:py-12">
      <h2 className="font-display text-[26px] font-bold leading-[30px] md:text-[28px] md:leading-[34px]">
        {failed ? EXPLORE_COPY.failedTitle : EXPLORE_COPY.emptyTitle}
      </h2>
      <p className="max-w-md text-[15px] leading-[22px] text-brand-muted md:text-base md:leading-6">
        {failed ? EXPLORE_COPY.failedBody : EXPLORE_COPY.emptyBody}
      </p>
      {failed ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 flex h-12 items-center justify-center rounded-full border-2 border-brand-ink bg-white px-6 font-display text-base font-bold hover:bg-brand-tint"
        >
          check again
        </button>
      ) : (
        <StartLink className="bg-brand mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full border-2 border-brand-ink px-8 font-display text-lg font-bold md:w-auto">
          <Plus className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden="true" />
          start something
        </StartLink>
      )}
    </div>
  )
}

/** The story 9 card, in a grid, for the trips a search or a filter found. */
function Results({ trips, viewerId }: { trips: ExploreTrip[]; viewerId: string | null }) {
  const ids = useMemo(() => trips.slice(0, MAX_CARDS).map((t) => t.id), [trips])
  const key = ids.join(",")
  const [cards, setCards] = useState<DiscoverCardData[] | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    let cancelled = false
    setCards(null)
    setFailed(false)
    fetchCardsByIds(ids)
      .then((found) => !cancelled && setCards(found))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (ids.length ? load() : undefined), [load, ids.length])

  if (ids.length === 0) return <Empty />
  if (failed) return <Empty failed onRetry={load} />
  if (cards === null) return <CardListSkeleton label="finding them" />
  if (cards.length === 0) return <Empty />
  return <CardList cards={cards} viewerId={viewerId} />
}

/**
 * /explore: search, browse by interest, popular places. The address holds
 * what is being looked at (?q=, ?interest=, ?place=), so a result can be
 * linked to and the back button works.
 */
export function ExploreView({ viewerId }: { viewerId: string | null }) {
  const router = useRouter()
  const params = useSearchParams()
  const q = (params.get("q") ?? "").trim()
  const interest = interestBySlug(params.get("interest"))
  const place = (params.get("place") ?? "").trim().toLowerCase()
  const looking = Boolean(q || interest || place)

  const [typed, setTyped] = useState(q)
  useEffect(() => setTyped(q), [q])

  const [trips, setTrips] = useState<ExploreTrip[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    let cancelled = false
    setTrips(null)
    setFailed(false)
    fetchExploreTrips()
      .then((found) => !cancelled && setTrips(found))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])
  useEffect(() => load(), [load])

  const interests = useMemo(() => interestsWithTrips(trips ?? []), [trips])
  const places = useMemo(() => popularPlaces(trips ?? []), [trips])
  // Story 105: a place with its own page links there; the rest filter in place.
  const pageSlugs = useMemo(
    () =>
      new Set(
        placePages(
          (trips ?? []).map((t) => ({ id: t.id, slug: null, title: t.title, location: t.location, kind: t.kind, stopCount: t.stops.length, listed: true })),
          1,
        ).map((p) => p.slug),
      ),
    [trips],
  )
  const placeHref = (name: string) => {
    const slug = placeSlug(placeKey(name))
    return slug && pageSlugs.has(slug) ? placePath(slug) : null
  }
  const found = useMemo(() => {
    if (!trips) return []
    if (q) return searchTrips(trips, q)
    if (interest) return interestTrips(trips, interest)
    if (place) return placeTrips(trips, place)
    return []
  }, [trips, q, interest, place])

  const search = (event: FormEvent) => {
    event.preventDefault()
    const text = typed.trim()
    router.push(text ? `/explore?q=${encodeURIComponent(text)}` : "/explore")
  }

  const placeLabel = places.find((p) => p.slug === place)?.name
  const title = resultsTitle({ q, interest, place: placeLabel ?? place })

  return (
    <>
      <div className="bg-brand rounded-b-[28px] px-5 pb-5 pt-3 md:px-[5%] md:pb-[30px] md:pt-5">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-3">
          <div className="flex flex-col md:gap-2">
            <h1 className="font-display text-[26px] font-bold leading-[30px] md:text-[2.75rem] md:leading-[1.15]">{EXPLORE_COPY.title}</h1>
            <p className="text-[15px] leading-[22px] md:text-[17px] md:leading-[26px]">{EXPLORE_COPY.intro}</p>
          </div>
          <form role="search" onSubmit={search} className="flex max-w-[640px] flex-col gap-2 sm:flex-row">
            <label htmlFor="explore-search" className="sr-only">
              {EXPLORE_COPY.searchLabel}
            </label>
            <div className="relative min-w-0 flex-1">
              <input
                id="explore-search"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={EXPLORE_COPY.searchHint}
                className="h-12 w-full rounded-full border-2 border-brand-ink bg-white pl-5 pr-12 text-base text-brand-ink placeholder:text-brand-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-ink focus-visible:ring-offset-2 [&::-webkit-search-cancel-button]:hidden"
              />
              {typed && (
                <button
                  type="button"
                  aria-label="clear search"
                  onClick={() => {
                    setTyped("")
                    if (q) router.push("/explore")
                  }}
                  className="absolute right-0.5 top-0.5 flex h-11 w-11 items-center justify-center rounded-full text-brand-ink"
                >
                  <X className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="flex h-12 flex-none items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-brand-ink px-6 font-display text-base font-bold text-white"
            >
              <Search className="h-[17px] w-[17px]" strokeWidth={2.5} aria-hidden="true" />
              search
            </button>
          </form>
        </div>
      </div>

      <main className="px-5 pb-12 pt-5 md:px-[5%] md:pt-7">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-9">
          {failed ? (
            <Empty failed onRetry={load} />
          ) : trips === null ? (
            <CardListSkeleton label="loading explore" />
          ) : looking ? (
            <section aria-labelledby="explore-results" className="flex flex-col gap-4">
              <Link
                href="/explore"
                className="inline-flex min-h-[44px] items-center gap-2 self-start text-[15px] font-semibold text-brand-ink underline underline-offset-[3px]"
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                {EXPLORE_COPY.back}
              </Link>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h2 id="explore-results" className={`${SECTION_TITLE} break-words`}>
                  {title}
                </h2>
                {found.length > 0 && (
                  <span role="status" className="text-[13px] font-semibold text-brand-muted">
                    {countWords(found.filter((t) => t.kind === "trip").length, found.filter((t) => t.kind === "event").length)}
                  </span>
                )}
              </div>
              <Results trips={found} viewerId={viewerId} />
            </section>
          ) : (
            <>
              {interests.length > 0 && (
                <section aria-labelledby="explore-interests" className="flex flex-col gap-3.5">
                  <h2 id="explore-interests" className={SECTION_TITLE}>
                    {EXPLORE_COPY.interests}
                  </h2>
                  <ul className={TILE_GRID}>
                    {interests.map(({ interest: item, count }) => (
                      <li key={item.slug} className="flex min-w-0 pb-1 pr-1">
                        <Link href={`/explore?interest=${item.slug}`} className={`${TILE} w-full`}>
                          <span className="flex min-w-0 flex-col">
                            <span className="font-display text-lg font-bold leading-6">{item.label}</span>
                            <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">{count} to look at</span>
                          </span>
                          <ArrowRight className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {places.length > 0 && (
                <section aria-labelledby="explore-places" className="flex flex-col gap-3.5">
                  <h2 id="explore-places" className={SECTION_TITLE}>
                    {EXPLORE_COPY.places}
                  </h2>
                  <ul className={TILE_GRID}>
                    {places.map((item) => (
                      <li key={item.slug} className="flex min-w-0 pb-1 pr-1">
                        <Link href={placeHref(item.name) ?? `/explore?place=${item.slug}`} className={`${TILE} w-full`}>
                          <span className="flex min-w-0 items-center gap-3">
                            <MapPin className="h-5 w-5 flex-none" strokeWidth={2.5} aria-hidden="true" />
                            <span className="flex min-w-0 flex-col">
                              <span className="break-words font-display text-lg font-bold leading-6">{item.name}</span>
                              <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">
                                {countWords(item.trips, item.events)}
                              </span>
                            </span>
                          </span>
                          <ArrowRight className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {interests.length === 0 && places.length === 0 && <Empty />}

              {DEALS_ENABLED && <SpecialDeals />}
            </>
          )}
        </div>
      </main>
    </>
  )
}
