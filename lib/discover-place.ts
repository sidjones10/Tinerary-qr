/**
 * Story 67, place mode: once a visitor goes into a plan that has a place,
 * scrolling moves through other people's public plans for that same place.
 */
import { placeWord, type DiscoverCardData, type DiscoverFilter } from "@/lib/discover"
import { placeKey, placeSlug, samePlace } from "@/lib/place-key"

type Placed = Pick<DiscoverCardData, "id" | "location" | "kind">

function byKind<T extends Placed>(cards: T[], filter: DiscoverFilter): T[] {
  return filter === "all" ? cards : cards.filter((card) => card.kind === filter)
}

function unique<T extends { id: string }>(cards: T[]): T[] {
  const seen = new Set<string>()
  return cards.filter((card) => !seen.has(card.id) && !!seen.add(card.id))
}

/**
 * The plans place mode scrolls through: the plan it was entered from first,
 * then every other plan for that place in the order discover ranks them.
 * No plan shows twice, and the one entered from never comes round again.
 * The trips / events filter still applies to the others.
 */
export function placeFeed<T extends Placed>(all: T[], fromId: string, filter: DiscoverFilter): T[] {
  const from = all.find((card) => card.id === fromId)
  const key = placeKey(from?.location)
  if (!from || !key) return []
  const others = byKind(unique(all), filter).filter((card) => card.id !== from.id && samePlace(key, placeKey(card.location)))
  return [from, ...others]
}

/**
 * The plans for a place named only by a link (?place=new-york, no plan to
 * start from, or that plan is gone): every plan whose town has that name.
 */
export function placeFeedBySlug<T extends Placed>(all: T[], slug: string, filter: DiscoverFilter): T[] {
  return byKind(unique(all), filter).filter((card) => placeSlug(placeKey(card.location)) === slug)
}

/** How many plans there are for this plan's place, itself included. 0 without a place. */
export function placeCount(all: Placed[], card: Placed): number {
  const key = placeKey(card.location)
  if (!key) return 0
  return unique(all).filter((other) => samePlace(key, placeKey(other.location))).length
}

/** The place's name for the chip and buttons, as the plan's owner typed it ("Amsterdam"). */
export function placeLabel(card: Pick<DiscoverCardData, "location">): string {
  return placeKey(card.location) ? placeWord(card.location) : ""
}

const plans = (n: number) => `${n} ${n === 1 ? "plan" : "plans"}`

/** "amsterdam · 14 plans" on the chip pinned at the top. */
export function chipText(label: string, count: number): string {
  return `${label} · ${plans(count)}`
}

/** "13 more" beside "more amsterdam plans". */
export function moreCountText(others: number): string {
  return `${others} more`
}
