/**
 * Seasons: dated releases of auteurs and their featured itineraries.
 * Everything about a season, its date included, comes from the `seasons`
 * table. These helpers only decide how a row is worded and which season the
 * page leads with.
 */

export type AuteurTier = "Founder" | "Anchor" | "Taste-Maker" | "Wildcard"

export interface Season {
  id: string
  number: number
  title: string
  /** First day of the release month, yyyy-mm-dd. */
  release_month: string
  /** The exact day, once it has been set. */
  release_date: string | null
  status: "upcoming" | "released"
}

export interface Auteur {
  id: string
  name: string
  tier: AuteurTier
  bio: string
  imageUrl: string | null
  profileId: string | null
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

function ymd(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "")
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

/** "January 2027" until the day is set, then "January 14, 2027". */
export function seasonDateText(season: Pick<Season, "release_month" | "release_date">): string {
  const exact = season.release_date ? ymd(season.release_date) : null
  if (exact) return `${MONTHS[exact.m - 1]} ${exact.d}, ${exact.y}`
  const month = ymd(season.release_month)
  return month ? `${MONTHS[month.m - 1]} ${month.y}` : ""
}

/** "Season One arrives January 2027" / "Season One arrives January 14, 2027". */
export function seasonArrivalLine(season: Pick<Season, "title" | "release_month" | "release_date">): string {
  return `${season.title} arrives ${seasonDateText(season)}`
}

export function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

/** Out when marked released, or when its exact release day has arrived. */
export function isSeasonReleased(season: Pick<Season, "status" | "release_date">, today: string = todayKey()): boolean {
  if (season.status === "released") return true
  return !!season.release_date && season.release_date.slice(0, 10) <= today
}

export interface SeasonLineup {
  /** The newest season that is out: its auteurs and itineraries lead the page. */
  current: Season | null
  /** The next season still to come: shown as a dated state with email signup. */
  upcoming: Season | null
  /** Earlier seasons that are out, newest first. */
  archive: Season[]
}

export function arrangeSeasons(seasons: Season[], today: string = todayKey()): SeasonLineup {
  const byNumber = [...seasons].sort((a, b) => a.number - b.number)
  const released = byNumber.filter((s) => isSeasonReleased(s, today))
  const pending = byNumber.filter((s) => !isSeasonReleased(s, today))
  const current = released.length > 0 ? released[released.length - 1] : null
  return {
    current,
    upcoming: pending[0] ?? null,
    archive: released.slice(0, -1).reverse(),
  }
}

export function seasonHref(season: Pick<Season, "number">): string {
  return `/auteurs/season/${season.number}`
}

export const AUTEUR_TIERS: { label: AuteurTier; heading: string; description: string }[] = [
  { label: "Founder", heading: "The Founder", description: "" },
  { label: "Anchor", heading: "The Anchors", description: "Names that carry their own editorial weight." },
  {
    label: "Taste-Maker",
    heading: "The Taste-Makers",
    description: "Smaller audiences, outsized influence on the people the anchors influence.",
  },
  { label: "Wildcard", heading: "The Wildcards", description: "From outside travel." },
]
