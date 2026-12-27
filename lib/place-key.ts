/**
 * Story 67: when are two plans in the same place?
 *
 * A plan's place is one free-text field, `itineraries.location`, exactly as
 * the owner typed it ("amsterdam", "New York, NY", "500 Main St, Marfa, TX").
 * There is no city id or country code, so the match is made here from the
 * text:
 *
 * - the town is the first part that isn't a street address (a part starting
 *   with a number is skipped), in lowercase without accents;
 * - known nicknames land on one name ("nyc", "new york city", "manhattan" are
 *   all "new york"), from CITY_ALIASES;
 * - the part after the town, when there is one, is the state or country,
 *   with abbreviations spelled out ("TX" is "texas", "UK" is "united kingdom");
 * - two places match when the towns match and they don't name different
 *   states or countries. "Amsterdam" matches "Amsterdam, Netherlands";
 *   "Paris, TX" doesn't match "Paris, France".
 */
import { CITY_ALIASES, COUNTRY_CODES, STATE_ABBREVIATIONS, US_STATES } from "@/lib/location-utils"

export interface PlaceKey {
  town: string
  /** The state or country, spelled out, or null when none was typed. */
  region: string | null
}

const DC = "washington d.c."

function clean(part: string): string {
  return part
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

const ALIAS: Record<string, string> = Object.entries(CITY_ALIASES).reduce(
  (acc, [city, aliases]) => {
    acc[city] = city
    for (const alias of aliases) acc[alias] = city
    return acc
  },
  {} as Record<string, string>,
)

function townName(part: string): string {
  const town = clean(part)
  return ALIAS[town] ?? ALIAS[town.replace(/\./g, "")] ?? town
}

function regionName(part: string): string {
  const region = clean(part).replace(/^the /, "")
  const upper = region.toUpperCase().replace(/\./g, "")
  if (US_STATES[upper]) return US_STATES[upper].toLowerCase()
  if (COUNTRY_CODES[upper]) return COUNTRY_CODES[upper].toLowerCase()
  if (region === "united states of america") return "united states"
  if (STATE_ABBREVIATIONS[region]) return region
  return region
}

/** The town and region a typed place stands for, or null when there's no place. */
export function placeKey(location: string | null | undefined): PlaceKey | null {
  const parts = (location ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => clean(part))
  const start = parts.findIndex((part) => !/^\d/.test(part))
  if (start < 0) return null
  let town = townName(parts[start])
  let region: string | null = parts[start + 1] ? regionName(parts[start + 1]) : null
  if (town === "washington" && (region === DC || region === "district of columbia")) {
    town = DC
    region = null
  }
  if (town === DC) region = null
  if (!town) return null
  return { town, region: region || null }
}

/** Same town, and not two different states or countries. */
export function samePlace(a: PlaceKey | null, b: PlaceKey | null): boolean {
  if (!a || !b || a.town !== b.town) return false
  return !a.region || !b.region || a.region === b.region
}

/** Every state, province and country typed after the town: "San Mateo, Alajuela, Costa Rica" is in both. */
export function placeRegions(location: string | null | undefined): string[] {
  const parts = (location ?? "").split(",").map((part) => part.trim()).filter((part) => clean(part))
  const start = parts.findIndex((part) => !/^\d/.test(part))
  return start < 0 ? [] : parts.slice(start + 1).map(regionName)
}

/** "Costa Rica" or "TX" as a state or country, when that is all that was typed. */
export function placeAsRegion(location: string | null | undefined): string | null {
  const parts = (location ?? "").split(",").filter((part) => clean(part))
  return parts.length === 1 && !/^\s*\d/.test(parts[0]) ? regionName(parts[0]) : null
}

/** The town as it goes in a link: "new york" is "new-york". */
export function placeSlug(key: PlaceKey | null): string {
  return (key?.town ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
}
