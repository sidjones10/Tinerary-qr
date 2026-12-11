/**
 * Starters: the ready-made trips and events offered on step 2 of the start
 * flow. They are rows in `plan_starters`, each with a type, so the list can
 * change without a deploy.
 */
import { storedKind, type StartKind, type Starter } from "@/lib/start-flow"

export const STARTER_COLUMNS = "slug, name, description, default_stops, kind"

/** A row of `plan_starters` as the screens use it. Rows from before starters had a type are events. */
export function toStarter(row: any): Starter {
  return {
    slug: row.slug,
    name: row.name,
    description: row.description ?? "",
    stops: row.default_stops ?? [],
    kind: row.kind === "trip" ? "trip" : "plan",
  }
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
