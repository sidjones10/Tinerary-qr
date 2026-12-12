/**
 * Story 63: a public plan can hide the exact address.
 *
 * A stop has a name ("rosario's", "maya's place") and an optional address.
 * On a plan that is listed on discover, people who are not on the plan see
 * the stop's name and the area only: the city or neighbourhood, never the
 * street address. The exact text lives in `stop_addresses`, which only the
 * owner, co-hosts and people who answered "i'm in" or "maybe" can read
 * (migration 123). `activities.location` keeps the area.
 *
 * `stopArea` here and `public.stop_area()` in migration 123 are the same
 * rule; __tests__/stop-addresses-db.test.ts checks they agree.
 */

const STREET_WORDS =
  "street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|pl|court|ct|circle|cir|parkway|pkwy|highway|hwy|loop|terrace|ter|trail|trl|square|sq|plaza|alley|crescent"

/** A number followed, within a few words, by a street word: "910 s alamo st", "1000 5th ave". */
const STREET_SOURCE = `\\b\\d{1,6}[a-z]?\\s+(?:[\\w.'’-]+\\s+){0,4}(?:${STREET_WORDS})\\b\\.?`

/** A part that starts with a house number: "910 s alamo". */
const HOUSE_NUMBER = /^\d+[a-z]?\s+\S/i
/** A US zip code standing on its own. */
const POSTCODE = /(^|\s)\d{5}(?:-\d{4})?(?=\s|$)/g

/** The first likely street address in some text, or null. */
export function findStreetAddress(text: string | null | undefined): string | null {
  if (!text) return null
  const match = new RegExp(STREET_SOURCE, "i").exec(text)
  return match ? match[0].trim() : null
}

/** True when the text holds what looks like a street address. */
export function looksLikeStreetAddress(text: string | null | undefined): boolean {
  return findStreetAddress(text) !== null
}

/**
 * The area of a place: what is left once house numbers, street addresses and
 * zip codes are taken out. "rosario's, 910 S Alamo St, San Antonio, TX 78205"
 * becomes "rosario's, San Antonio, TX". Null when nothing is left. Running it
 * on its own answer changes nothing.
 */
export function stopArea(place: string | null | undefined): string | null {
  if (!place || !place.trim()) return null
  const parts: string[] = []
  for (const raw of place.split(/\s*,\s*/)) {
    let part = raw.trim()
    if (HOUSE_NUMBER.test(part)) continue
    part = part.replace(new RegExp(STREET_SOURCE, "gi"), " ")
    part = part.replace(POSTCODE, " ")
    part = part.replace(/\s+/g, " ").trim()
    if (part) parts.push(part)
  }
  return parts.length ? parts.join(", ") : null
}

/**
 * Take a street address out of a stop's name or note, for "hide it": the
 * text without it, tidied, and the address that was in it.
 */
export function takeStreetAddress(text: string): { rest: string; address: string } | null {
  const address = findStreetAddress(text)
  if (!address) return null
  const at = text.indexOf(address)
  // "dinner at 1418 w magnolia ave": the "at" goes with it.
  const before = text.slice(0, at).replace(/\s*(?:\bat|\bto|\bnear|@)\s*$/i, "")
  const rest = `${before} ${text.slice(at + address.length)}`
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/(^|[\s,;:])[,;:]+/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:·-]+|[\s,;:·-]+$/g, "")
  return { rest, address }
}

/** A row of trip_stop_addresses(). */
export interface StopAddressRow {
  activity_id: string
  address: string
}

/** The answer of trip_stop_addresses() as a map from stop id to its exact address. */
export function addressMap(rows: unknown): Record<string, string> {
  const map: Record<string, string> = {}
  if (!Array.isArray(rows)) return map
  for (const row of rows as StopAddressRow[]) {
    if (row && typeof row.activity_id === "string" && typeof row.address === "string" && row.address.trim()) {
      map[row.activity_id] = row.address
    }
  }
  return map
}

/**
 * What a stop's place shows. The exact address when this viewer was given one;
 * otherwise, on a plan listed on discover, the area only.
 */
export function shownPlace(
  location: string | null | undefined,
  exact: string | null | undefined,
  opts: { listed: boolean },
): string | null {
  if (exact && exact.trim()) return exact
  if (!location) return null
  return opts.listed ? stopArea(location) : location
}

/** A plan's own place for link previews and discover cards: never a street address. */
export function placeForCards(place: string | null | undefined): string | null {
  return stopArea(place)
}
