/**
 * Words and sums for the public profile. Pure, so the page and its tests
 * agree on what a profile says.
 */
import { seasonDateText, type Season } from "@/lib/seasons"
import type { CardKind, DiscoverCardData } from "@/lib/discover"

export type ProfileViewer = "guest" | "member" | "owner"

export function profileViewer(viewerId: string | null | undefined, profileId: string): ProfileViewer {
  if (!viewerId) return "guest"
  return viewerId === profileId ? "owner" : "member"
}

/** "nh" for Noor Haddad, "n" for a single name. Lowercase, like the rest of the page. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  const letters = words.length === 1 ? words[0].charAt(0) : words[0].charAt(0) + words[words.length - 1].charAt(0)
  return letters.toLowerCase()
}

/** The name the follow button uses: "follow noor". */
export function firstNameLower(name: string): string {
  return (name.trim().split(/\s+/)[0] || "").toLowerCase()
}

export function handleText(username: string | null | undefined): string {
  const clean = (username || "").trim().replace(/^@+/, "")
  return clean ? `@${clean.toLowerCase()}` : ""
}

/** "2,140": counts are grouped the same way whatever the visitor's locale. */
export function countText(n: number): string {
  return Math.max(0, Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

export interface ProfileStats {
  made: number
  stolen: number
}

/** "trips made" counts everything published; "times stolen" adds up the copies. */
export function profileStats(cards: DiscoverCardData[]): ProfileStats {
  return { made: cards.length, stolen: cards.reduce((sum, card) => sum + Math.max(0, card.steals), 0) }
}

/** One tab's cards: the most stolen first, the rest in the order given (newest first). */
export function tabCards(cards: DiscoverCardData[], kind: CardKind): DiscoverCardData[] {
  return cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.kind === kind)
    .sort((a, b) => b.card.steals - a.card.steals || a.index - b.index)
    .map(({ card }) => card)
}

/** The card that carries "most stolen": the top one, once it has been stolen at all. */
export function mostStolenId(cards: DiscoverCardData[]): string | null {
  let top: DiscoverCardData | null = null
  for (const card of cards) if (card.steals > 0 && (!top || card.steals > top.steals)) top = card
  return top ? top.id : null
}

/** How many cards a tab shows before "see all". */
export const PROFILE_FIRST_CARDS = 3

export function seeAllText(total: number, kind: CardKind): string {
  return `see all ${total} ${kind}s`
}

export interface AuteurSeason {
  /** "season NN", zero-padded */
  short: string
  /** "picked by tinerary for season NN · <its release date>" */
  line: string
}

/** Both come from a row of the seasons table: its number and its release date. */
export function auteurSeason(season: Pick<Season, "number" | "release_month" | "release_date">): AuteurSeason {
  const short = `season ${String(season.number).padStart(2, "0")}`
  const label = seasonDateText(season).toLowerCase()
  return { short, line: label ? `picked by tinerary for ${short} · ${label}` : `picked by tinerary for ${short}` }
}

export function emptyOwnerTitle(kind: CardKind): string {
  return `your first ${kind} goes here`
}

export function emptyOwnerCta(kind: CardKind): string {
  return kind === "trip" ? "start a trip" : "start an event"
}

export function emptyOtherText(kind: CardKind, first: string): string {
  return `no ${kind}s from ${first || "them"} yet. follow to see the first one.`
}
