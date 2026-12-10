"use client"

import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { CARD_GRID } from "@/components/discover/discover-feed"
import type { DiscoverCardData } from "@/lib/discover"

/** The discover card in a plain grid: the following tab, saved and liked lists. */
export function CardList({
  cards,
  viewerId,
  onSavedChange,
}: {
  cards: DiscoverCardData[]
  viewerId: string | null
  onSavedChange?: (card: DiscoverCardData, saved: boolean) => void
}) {
  return (
    <ul className={CARD_GRID}>
      {cards.map((card) => (
        <li key={card.id} className="flex min-w-0">
          <DiscoverCard
            card={card}
            viewerId={viewerId}
            onSavedChange={onSavedChange ? (saved) => onSavedChange(card, saved) : undefined}
            className="w-full"
          />
        </li>
      ))}
    </ul>
  )
}

export function CardListSkeleton({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <div role="status" aria-label={label}>
      <p className="mb-4 text-base font-semibold">{label}…</p>
      <div className={CARD_GRID}>
        {Array.from({ length: count }, (_, i) => (
          <DiscoverCardSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
