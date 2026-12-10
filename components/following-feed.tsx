"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { CardList, CardListSkeleton } from "@/components/discover/card-list"
import { fetchFollowingCards } from "@/lib/discover-data"
import type { DiscoverCardData } from "@/lib/discover"

/** The feed's "following" tab: published trips from authors this person follows. */
export function FollowingFeed({ userId }: { userId: string }) {
  const [state, setState] = useState<{ following: number; cards: DiscoverCardData[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchFollowingCards(userId)
      .then((result) => !cancelled && setState(result))
      .catch(() => !cancelled && setState({ following: 0, cards: [] }))
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!state) {
    return (
      <div className="brand-page bg-transparent">
        <CardListSkeleton label="loading trips from people you follow" />
      </div>
    )
  }

  if (state.cards.length === 0) {
    return (
      <div className="brand-page brand-card-flat mx-auto max-w-xl p-8 text-center">
        <h2 className="brand-heading text-2xl">
          {state.following === 0 ? "you’re not following anyone yet" : "nothing published yet"}
        </h2>
        <p className="mt-2 text-brand-muted">
          {state.following === 0
            ? "follow someone from their profile and their trips show up here."
            : "the people you follow haven’t published a trip yet."}
        </p>
        <Link href="/discover" className="btn-brand mt-5">
          find people
        </Link>
      </div>
    )
  }

  return (
    <div className="brand-page bg-transparent">
      <CardList cards={state.cards} viewerId={userId} />
    </div>
  )
}
