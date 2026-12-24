/**
 * Story 92: public stays the preselected choice, but a plan with something
 * private in it starts private, and the screen says why.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { draftFromTrip, tripChanges } from "@/lib/draft-store"
import {
  draftFromStarter,
  normalizeDraft,
  pickVisibility,
  privateReason,
  privateReasonLine,
  startingRule,
  VISIBILITY_COPY,
  type PlanDraft,
  type Starter,
} from "@/lib/start-flow"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

const starter = (slug: string, name = slug): Starter => ({ slug, name, description: "", stops: ["dinner"], kind: "trip" })

function withStop(patch: { name?: string; address?: string; note?: string }, base: PlanDraft = draftFromStarter("plan", null)): PlanDraft {
  return startingRule({ ...base, days: [{ id: "d1", stops: [{ id: "s1", name: "dinner", time: "", address: "", note: "", ...patch }] }] })
}

describe("what is preselected", () => {
  it("is public for a plan with nothing private in it", () => {
    expect(draftFromStarter("trip", null).visibility).toBe("public")
    expect(withStop({ name: "tacos at la gloria" }).visibility).toBe("public")
    expect(privateReason(withStop({}))).toBeNull()
  })

  it.each([
    "1418 w magnolia ave, san antonio, tx 78201",
    "910 S Alamo",
    "Calle 60 #491, Mérida",
    "12 rue de Rivoli, Paris",
  ])("is private once a stop has a street address: %s", (address) => {
    const draft = withStop({ address })
    expect(draft.visibility).toBe("private")
    expect(privateReason(draft)).toBe("address")
  })

  it("a venue or a city in the address box is not a street address", () => {
    expect(withStop({ address: "san antonio, tx" }).visibility).toBe("public")
    expect(withStop({ address: "the pearl" }).visibility).toBe("public")
  })

  it("finds a street address typed into a stop's name or the plan's place", () => {
    expect(privateReason(withStop({ name: "dinner at 1418 w magnolia ave" }))).toBe("address")
    expect(privateReason(startingRule({ ...draftFromStarter("plan", null), place: "1418 w magnolia ave" }))).toBe("address")
  })

  it("is private with a note or a photo", () => {
    expect(privateReason(withStop({ note: "door code 4471" }))).toBe("note")
    expect(withStop({ note: "door code 4471" }).visibility).toBe("private")
    expect(withStop({ note: "   " }).visibility).toBe("public")
    const photo = startingRule({ ...draftFromStarter("trip", null), cover: "data:image/jpeg;base64,AAAA" })
    expect(photo.visibility).toBe("private")
    expect(privateReason(photo)).toBe("photo")
  })

  it.each(["bach-weekend", "family-reunion", "birthday-at-home"])("is private from the family starter %s", (slug) => {
    const draft = draftFromStarter("trip", starter(slug))
    expect(draft.visibility).toBe("private")
    expect(privateReason(draft)).toBe("starter")
  })

  it("other starters start public", () => {
    expect(draftFromStarter("trip", starter("beach-trip")).visibility).toBe("public")
  })

  it("goes back to public when the private thing is taken out again", () => {
    const draft = withStop({ address: "910 S Alamo" })
    expect(withStop({ address: "" }, draft).visibility).toBe("public")
  })

  it("says why in one line", () => {
    expect(privateReasonLine(withStop({ address: "910 S Alamo" }))).toBe("this has an address in it, so it starts private.")
    expect(privateReasonLine(withStop({ note: "door code" }))).toBe("this has a note in it, so it starts private.")
    expect(privateReasonLine(draftFromStarter("trip", starter("bach-weekend")))).toBe("this is a bach weekend, so it starts private.")
    expect(privateReasonLine(withStop({}))).toBe("")
  })
})

describe("the owner's own choice wins", () => {
  it("public stays public when an address is added after choosing it", () => {
    const chosen = pickVisibility(withStop({ address: "910 S Alamo" }), "public")
    expect(chosen.visibility).toBe("public")
    expect(withStop({ address: "12 Oak St" }, chosen).visibility).toBe("public")
    expect(privateReasonLine(chosen)).toBe("")
  })

  it("private stays private, with no made-up reason", () => {
    const chosen = pickVisibility(withStop({}), "private")
    expect(startingRule(chosen).visibility).toBe("private")
    expect(privateReasonLine(chosen)).toBe("")
  })

  it("a private account's plan is never turned public by the rule", () => {
    const base = draftFromStarter("plan", null, "private")
    expect(withStop({ address: "910 S Alamo" }, base).visibility).toBe("private")
    expect(withStop({ address: "" }, withStop({ address: "910 S Alamo" }, base)).visibility).toBe("private")
  })

  it("survives a reload", () => {
    const stored = (d: PlanDraft) => normalizeDraft(JSON.parse(JSON.stringify(d)))!
    expect(startingRule(stored(pickVisibility(withStop({ note: "x" }), "public"))).visibility).toBe("public")
    expect(privateReasonLine(stored(withStop({ note: "x" })))).toBe("this has a note in it, so it starts private.")
  })
})

describe("the two options", () => {
  it("are one line each", () => {
    expect(VISIBILITY_COPY).toEqual({
      public: { title: "anyone with the link or on discover" },
      private: { title: "only people i add" },
    })
  })

  it("there is no third state", () => {
    for (const file of ["components/start/plan-editor.tsx", "components/event-private.tsx", "lib/start-flow.ts"]) {
      expect(read(file)).not.toContain("not shared yet")
    }
  })
})

describe("plans that are already made", () => {
  it("an old never-shared plan opens as private, and saving never lists it", () => {
    const trip = { title: "old one", kind: "event", is_public: false, show_on_discover: true }
    const draft = draftFromTrip(trip, [])
    expect(draft.visibility).toBe("private")
    expect(tripChanges(draft, [], { makePublic: true, tripTimeZone: null }).trip.show_on_discover).toBe(false)
  })

  it("editing one keeps its setting whatever is added", () => {
    const draft = draftFromTrip({ title: "x", kind: "event", is_public: true, show_on_discover: true }, [
      { id: "a", title: "dinner", location: "910 S Alamo", description: "code 1" },
    ])
    expect(draft.visibility).toBe("public")
  })
})

describe("no cover the owner did not choose", () => {
  it("no page fills in a stock photo", () => {
    for (const file of ["app/for-you/page.tsx", "app/search/page.tsx"]) {
      expect(read(file)).not.toMatch(/unsplash|image_url \|\| ["']\/placeholder/)
    }
  })
})
