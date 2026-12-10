"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Search } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { CardList, CardListSkeleton } from "@/components/discover/card-list"
import { fetchKeptCards } from "@/lib/discover-data"
import type { DiscoverCardData } from "@/lib/discover"
import { tripStartSortValue } from "@/lib/trip-dates"
import { useAuth } from "@/providers/auth-provider"

const COPY = {
  save: {
    title: "saved",
    sub: "trips and events you kept for later",
    search: "search what you saved",
    recent: "recently saved",
    empty: "nothing saved yet",
    emptyBody: "tap save on a trip or event and it shows up here.",
    signIn: "sign in to see what you saved",
    loading: "loading what you saved",
  },
  like: {
    title: "liked",
    sub: "trips and events you liked",
    search: "search what you liked",
    recent: "recently liked",
    empty: "no likes yet",
    emptyBody: "trips and events you liked show up here.",
    signIn: "sign in to see what you liked",
    loading: "loading what you liked",
  },
} as const

/** The saved list and the liked list: the same page around the discover card. */
export function KeptPage({ type }: { type: "save" | "like" }) {
  const copy = COPY[type]
  const { user, isLoading } = useAuth()
  const [cards, setCards] = useState<DiscoverCardData[] | null>(null)
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<"recent" | "title" | "date">("recent")

  useEffect(() => {
    if (isLoading) return
    if (!user) {
      setCards([])
      return
    }
    let cancelled = false
    fetchKeptCards(user.id, type)
      .then((rows) => !cancelled && setCards(rows))
      .catch(() => !cancelled && setCards([]))
    return () => {
      cancelled = true
    }
  }, [user, isLoading, type])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    let rows = cards ?? []
    if (q) {
      rows = rows.filter((card) =>
        [card.title, card.location, card.author.name, ...card.firstStops].some((text) => (text || "").toLowerCase().includes(q)),
      )
    }
    if (sort === "title") rows = [...rows].sort((a, b) => a.title.localeCompare(b.title))
    if (sort === "date") {
      const value = (card: DiscoverCardData) => tripStartSortValue(card.startDate, null, Number.MAX_SAFE_INTEGER)
      rows = [...rows].sort((a, b) => value(a) - value(b))
    }
    return rows
  }, [cards, query, sort])

  const loading = cards === null
  const total = cards?.length ?? 0

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="brand-page flex-1 bg-transparent">
        <div className="container px-4 py-6 md:py-10">
          <Link href="/" className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-semibold underline underline-offset-2">
            <ArrowLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            back to your feed
          </Link>
          <h1 className="mt-2 font-display text-[2rem] font-bold leading-[1.15] md:text-[2.75rem]">{copy.title}</h1>
          <p className="mt-1 text-brand-muted">{total > 0 ? `${total} ${total === 1 ? "plan" : "plans"} · ${copy.sub}` : copy.sub}</p>

          {total > 0 && (
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <label className="relative flex-1 sm:max-w-md">
                <span className="sr-only">{copy.search}</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
                <input
                  type="search"
                  placeholder={copy.search}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="brand-field h-12 w-full rounded-full pl-11 pr-4"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-sm font-semibold">sort by</span>
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as typeof sort)}
                  className="brand-field h-12 w-auto rounded-full px-4"
                >
                  <option value="recent">{copy.recent}</option>
                  <option value="title">title a–z</option>
                  <option value="date">trip date</option>
                </select>
              </label>
            </div>
          )}

          <div className="mt-6">
            {loading ? (
              <CardListSkeleton label={copy.loading} />
            ) : shown.length === 0 ? (
              <div className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-brand-ink px-6 py-10 text-center">
                <h2 className="font-display text-[26px] font-bold leading-[30px]">
                  {!user ? copy.signIn : query ? "no matches" : copy.empty}
                </h2>
                <p className="text-brand-muted">
                  {!user ? "you need an account to keep trips and events." : query ? "try a different word." : copy.emptyBody}
                </p>
                {!query && (
                  <Link
                    href={user ? "/discover" : `/auth?redirectTo=${encodeURIComponent(type === "save" ? "/saved" : "/liked")}`}
                    className="bg-brand mt-1 inline-flex h-14 items-center justify-center rounded-full border-2 border-brand-ink px-8 font-display text-lg font-bold"
                  >
                    {user ? "open discover" : "sign in"}
                  </Link>
                )}
              </div>
            ) : (
              <CardList
                cards={shown}
                viewerId={user?.id ?? null}
                onSavedChange={
                  type === "save"
                    ? (card, saved) => !saved && setCards((rows) => (rows ?? []).filter((row) => row.id !== card.id))
                    : undefined
                }
              />
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
