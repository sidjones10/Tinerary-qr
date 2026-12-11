/**
 * Starters: the ready-made trips and events offered on step 2 of the start
 * flow. They are rows in `plan_starters`, each with a type, so the list can
 * change without a deploy.
 */
import { dayCountText, stopCountText, storedKind, type StartKind, type Starter } from "@/lib/start-flow"

/**
 * Every column, so a row is read the same before and after a migration adds
 * one (115 added `default_days`). The table holds nothing private.
 */
export const STARTER_COLUMNS = "*"

const isStopList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string")

/**
 * A row of `plan_starters` as the screens use it. Rows from before starters
 * had a type are events. A trip row may carry `default_days`, its stops day by
 * day; otherwise, and always for an event, it is one day of `default_stops`.
 */
export function toStarter(row: any): Starter {
  const kind: StartKind = row.kind === "trip" ? "trip" : "plan"
  const flat: string[] = isStopList(row.default_stops) ? row.default_stops : []
  const given: string[][] | null =
    Array.isArray(row.default_days) && row.default_days.length > 0 && row.default_days.every(isStopList)
      ? row.default_days
      : null
  const stops = given ? given.flat() : flat
  const days = kind === "trip" && given ? given : [stops]
  return { slug: row.slug, name: row.name, description: row.description ?? "", stops, days, kind }
}

/** Top of a starter card: "3 days · 9 stops" for a multi-day trip, otherwise "3 stops". */
export function starterCountText(starter: Pick<Starter, "stops" | "days">): string {
  const days = starter.days?.length ?? 1
  const stops = stopCountText(starter.stops.length)
  return days > 1 ? `${dayCountText(days)} · ${stops}` : stops
}

/** The starters of one type, in the order given. */
export function startersOfKind(starters: Starter[], kind: StartKind): Starter[] {
  return starters.filter((s) => s.kind === kind)
}

/** The value of `plan_starters.kind` for a type. */
export function starterKindValue(kind: StartKind): "trip" | "event" {
  return storedKind(kind)
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]

/** "ready-made trips" / "ready-made events" */
export function readyMadeText(kind: StartKind, count = 2): string {
  const noun = kind === "trip" ? "trip" : "event"
  return `ready-made ${noun}${count === 1 ? "" : "s"}`
}

/** The line under "pick a starter": "six ready-made events. rename, reorder or delete anything after." */
export function startersHeading(kind: StartKind, count: number | null): string {
  if (count === null) return `${readyMadeText(kind)}. rename, reorder or delete anything after.`
  if (count === 0) return `no ${readyMadeText(kind)} yet.`
  // One card on its own isn't a choice worth counting (story 25).
  if (count === 1) return "start from this, or from scratch."
  const number = NUMBER_WORDS[count] ?? String(count)
  return `${number} ${readyMadeText(kind, count)}. rename, reorder or delete anything after.`
}

/** What a screen reader calls a starter card: "choose weekend away". */
export function starterButtonName(starter: Pick<Starter, "name">): string {
  return `choose ${starter.name}`
}

/** What "start from scratch" asks when no type has been chosen. */
export const SCRATCH_CHOICES: { kind: StartKind; label: string }[] = [
  { kind: "trip", label: "a trip" },
  { kind: "plan", label: "an event" },
]
