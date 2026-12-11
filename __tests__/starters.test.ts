import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { chosenKind, draftFromStarter, planHref } from "@/lib/start-flow"
import {
  readyMadeText,
  SCRATCH_CHOICES,
  STARTER_COLUMNS,
  starterCountText,
  starterButtonName,
  starterKindValue,
  startersHeading,
  startersOfKind,
  toStarter,
} from "@/lib/starters"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")
const picker = read("components/start/starter-picker.tsx")
const stepOne = read("app/start/page.tsx")
const scratch = read("components/start/scratch-link.tsx")
const migration = read("supabase/migrations/097_starter_kind.sql")

const rows = [
  { slug: "birthday-dinner", name: "birthday dinner", description: "one table.", default_stops: ["dinner", "drinks"], kind: "event" },
  { slug: "weekend-away", name: "weekend away", description: "two nights.", default_stops: ["arrive", "explore", "brunch"], kind: "trip" },
  { slug: "old-row", name: "old row", description: null, default_stops: null },
]

describe("starters carry a type", () => {
  it("reads the type from the row; a row without one is an event", () => {
    const starters = rows.map(toStarter)
    expect(starters.map((s) => s.kind)).toEqual(["plan", "trip", "plan"])
    expect(starters[2]).toEqual({ slug: "old-row", name: "old row", description: "", stops: [], days: [[]], kind: "plan" })
  })

  it("shows trip starters for a trip and event starters for an event", () => {
    const starters = rows.map(toStarter)
    expect(startersOfKind(starters, "trip").map((s) => s.slug)).toEqual(["weekend-away"])
    expect(startersOfKind(starters, "plan").map((s) => s.slug)).toEqual(["birthday-dinner", "old-row"])
    expect(starterKindValue("trip")).toBe("trip")
    expect(starterKindValue("plan")).toBe("event")
  })

  it("asks the table for the chosen type only", () => {
    expect(picker).toContain('.eq("kind", starterKindValue(kind))')
    expect(picker).toContain('.from("plan_starters")')
  })

  it("adds the type to the table without touching the starters already there", () => {
    expect(migration).toMatch(/add column if not exists kind text not null default 'event'/)
    expect(migration).toMatch(/check \(kind in \('trip', 'event'\)\)/)
    expect(migration).not.toMatch(/delete from|drop table|truncate/i)
  })

  it("a draft made from a starter takes the starter's type", () => {
    const trip = toStarter(rows[1])
    expect(draftFromStarter("plan", trip).kind).toBe("trip")
    expect(draftFromStarter("trip", null).kind).toBe("trip")
    expect(draftFromStarter("plan", null).kind).toBe("plan")
  })
})

describe("the heading", () => {
  it("says ready-made trips or ready-made events", () => {
    expect(readyMadeText("trip")).toBe("ready-made trips")
    expect(readyMadeText("plan")).toBe("ready-made events")
    expect(startersHeading("plan", 5)).toBe("five ready-made events. rename, reorder or delete anything after.")
    expect(startersHeading("trip", 12)).toBe("12 ready-made trips. rename, reorder or delete anything after.")
    expect(startersHeading("trip", null)).toBe("ready-made trips. rename, reorder or delete anything after.")
    expect(startersHeading("trip", 0)).toBe("no ready-made trips yet.")
  })

  it("with a single starter, offers it or scratch instead of counting one (story 25)", () => {
    expect(startersHeading("trip", 1)).toBe("start from this, or from scratch.")
    expect(startersHeading("plan", 1)).toBe("start from this, or from scratch.")
    expect(startersHeading("trip", 1)).not.toContain("one ready-made")
  })

  it("never counts six before it has counted", () => {
    expect(picker).not.toContain('"six"')
    expect(picker).not.toContain("ready-made plans")
  })
})

describe("start from scratch", () => {
  it("keeps the type chosen on step 2", () => {
    expect(picker).toMatch(/href=\{planHref\(kind\)\}[\s\S]{0,400}start from scratch/)
    expect(planHref("trip")).toBe("/start/plan?type=trip")
  })

  it("asks on step 1, where nothing has been chosen", () => {
    expect(stepOne).toContain("<ScratchLink />")
    expect(stepOne).not.toContain('planHref("plan")')
    expect(scratch).toContain("start from scratch")
    expect(SCRATCH_CHOICES).toEqual([
      { kind: "trip", label: "a trip" },
      { kind: "plan", label: "an event" },
    ])
  })

  it("knows when the address names no type", () => {
    expect(chosenKind("trip")).toBe("trip")
    expect(chosenKind("plan")).toBe("plan")
    expect(chosenKind(null)).toBeNull()
    expect(chosenKind("nonsense")).toBeNull()
  })
})

describe("the starter cards", () => {
  it("gives each card button a name", () => {
    expect(starterButtonName({ name: "weekend away" })).toBe("choose weekend away")
    expect(picker).toContain("aria-label={starterButtonName(starter)}")
    expect(picker).toContain("aria-describedby={`starter-${starter.slug}`}")
  })

  it("pins 'use this' to the bottom of the window at every width", () => {
    const footer = /<footer[\s\S]*?className="([^"]*)"/.exec(picker)?.[1] ?? ""
    expect(footer).toContain("fixed")
    expect(footer).toContain("bottom-0")
    expect(footer).toContain("inset-x-0")
    expect(footer).not.toMatch(/\b(md|lg|sm):(static|relative|sticky)\b/)
    expect(picker).toContain("style={{ height: barHeight }}")
  })
})

describe("multi-day trip starters (story 25)", () => {
  const cabin = {
    slug: "cabin-trip",
    name: "cabin trip",
    description: "a few nights out in the woods.",
    default_stops: ["arrive", "cook", "hike"],
    default_days: [["arrive", "cook"], ["hike", "visit lake"], ["head home"]],
    kind: "trip",
  }

  it("reads the days from the row, and flattens them for the stop count", () => {
    const starter = toStarter(cabin)
    expect(starter.days).toEqual([["arrive", "cook"], ["hike", "visit lake"], ["head home"]])
    expect(starter.stops).toEqual(["arrive", "cook", "hike", "visit lake", "head home"])
  })

  it("treats a row without days as one day of its stops", () => {
    expect(toStarter(rows[0]).days).toEqual([["dinner", "drinks"]])
    expect(toStarter(rows[2]).days).toEqual([[]])
    expect(toStarter({ ...cabin, default_days: "nonsense" }).days).toEqual([["arrive", "cook", "hike"]])
    expect(toStarter({ ...cabin, default_days: [] }).days).toEqual([["arrive", "cook", "hike"]])
  })

  it("an event starter is always one day, whatever the row says", () => {
    expect(toStarter({ ...cabin, kind: "event" }).days).toEqual([["arrive", "cook", "hike", "visit lake", "head home"]])
  })

  it("a draft from a multi-day starter gets one day per starter day", () => {
    const draft = draftFromStarter("trip", toStarter(cabin))
    expect(draft.days.map((d) => d.stops.map((s) => s.name))).toEqual([["arrive", "cook"], ["hike", "visit lake"], ["head home"]])
    expect(new Set(draft.days.map((d) => d.id)).size).toBe(3)
  })

  it("the card says how many days", () => {
    expect(starterCountText(toStarter(cabin))).toBe("3 days · 5 stops")
    expect(starterCountText(toStarter(rows[0]))).toBe("2 stops")
    expect(picker).toContain("starterCountText(starter)")
  })

  it("asks for the days column without breaking before the migration is applied", () => {
    expect(STARTER_COLUMNS).toBe("*")
  })

  it("adds the column without touching starters already there, and every trip has at least two days", () => {
    const sql = read("supabase/migrations/115_multi_day_starters.sql")
    expect(sql).toMatch(/add column if not exists default_days jsonb/)
    expect(sql).not.toMatch(/delete from|drop table|truncate|drop column/i)
    for (const slug of ["weekend-away", "cabin-trip", "beach-trip"]) expect(sql).toContain(`'${slug}'`)
  })
})
