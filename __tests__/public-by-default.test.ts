/**
 * Story 62: new trips and events default to public.
 *
 * - An account is not private unless its owner switches "private account" on.
 *   Off: new plans start public. On: new plans start private, and the profile
 *   lists nothing to other people.
 * - The per-trip choice always wins, and is shown in plain words with a
 *   one-tap switch on the last create step and on the "ready to share" screen.
 * - Visitors to a public plan never get the packing list, and get photos only
 *   when the owner made photos public.
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { draftFromStarter, startingVisibility, shareVisibilitySwitch, visibilityNote } from "@/lib/start-flow"
import { profileListing } from "@/lib/author-profile"
import { sectionIsPublic, shownSections, toTripExtras, type TripExtras } from "@/lib/trip-extras"
import {
  PRIVATE_ACCOUNT_DETAIL,
  PRIVATE_ACCOUNT_LABEL,
  privateAccountAnswers,
  privateAccountQuestion,
} from "@/lib/private-account"

const read = (path: string) => readFileSync(path, "utf8")

describe("the default for a new trip or event", () => {
  it("is public", () => {
    expect(draftFromStarter("trip", null).visibility).toBe("public")
    expect(draftFromStarter("plan", null).visibility).toBe("public")
  })

  it("is private for a private account", () => {
    expect(startingVisibility(false)).toBe("public")
    expect(startingVisibility(true)).toBe("private")
    expect(draftFromStarter("trip", null, startingVisibility(true)).visibility).toBe("private")
  })

  it("is set on the plan when it is sent, never on a draft row or by the database", () => {
    // The trip row is only made by the final button; drafts live in `drafts`.
    const sql = read("supabase/migrations/127_public_by_default.sql")
    expect(sql).not.toMatch(/alter column show_on_discover set default true/i)
  })
})

describe("the choice is seen, not buried", () => {
  it("says what each setting means in plain words", () => {
    expect(visibilityNote("public")).toBe("it’s public. anyone can find it on discover and steal it.")
    expect(visibilityNote("private")).toBe("it’s private. only people with the link can see it.")
  })

  it("offers the other setting with one tap on the ready screen", () => {
    expect(shareVisibilitySwitch("public")).toBe("make it private")
    expect(shareVisibilitySwitch("private")).toBe("make it public")
    const ready = read("components/start/link-ready.tsx")
    expect(ready).toContain("shareVisibilitySwitch")
  })
})

describe("private account", () => {
  it("is one plain setting", () => {
    expect(PRIVATE_ACCOUNT_LABEL).toBe("private account")
    expect(PRIVATE_ACCOUNT_DETAIL).toBe("new trips and events start private, and your profile lists nothing to other people.")
  })

  it("asks what to do with plans already on discover", () => {
    expect(privateAccountQuestion({ trips: 3, events: 0 })).toBe("3 of your trips are public. make them private?")
    expect(privateAccountQuestion({ trips: 0, events: 1 })).toBe("1 of your events is public. make it private?")
    expect(privateAccountQuestion({ trips: 1, events: 2 })).toBe("3 of your trips and events are public. make them private?")
    expect(privateAccountAnswers({ trips: 2, events: 0 })).toEqual({ yes: "make them private", no: "keep them public" })
    expect(privateAccountAnswers({ trips: 1, events: 0 })).toEqual({ yes: "make it private", no: "keep it public" })
  })

  it("lists nothing on the profile to other people", () => {
    const rows = [
      { id: "pub", show_on_discover: true },
      { id: "priv", show_on_discover: false },
    ]
    expect(profileListing(rows, false, true)).toEqual({ ids: [], privateIds: [] })
    // The owner still sees their own.
    expect(profileListing(rows, true, true)).toEqual({ ids: ["pub", "priv"], privateIds: ["priv"] })
    // Not private: unchanged.
    expect(profileListing(rows, false, false)).toEqual({ ids: ["pub"], privateIds: [] })
  })
})

describe("what a visitor to a public plan gets", () => {
  const extras = (over: Partial<TripExtras> = {}): TripExtras => ({
    role: "visitor",
    you: null,
    onDiscover: true,
    photosPublic: false,
    currency: "USD",
    on: { photos: true, packing: true, expenses: true, comments: true },
    canAddExpense: false, canPost: false, canWritePacking: false,
    ...over,
  })

  it("never the packing list, expenses or comments", () => {
    expect(sectionIsPublic("packing", true, true)).toBe(false)
    expect(sectionIsPublic("expenses", true, true)).toBe(false)
    expect(sectionIsPublic("comments", true, true)).toBe(false)
  })

  it("story 91: never the group's photos, even when story 62's switch was on", () => {
    expect(sectionIsPublic("photos", true, false)).toBe(false)
    expect(sectionIsPublic("photos", true, true)).toBe(false)
    expect(sectionIsPublic("photos", false, true)).toBe(false)
    expect(shownSections(extras())).toEqual([])
    expect(shownSections(extras({ photosPublic: true }))).toEqual([])
  })

  it("reads the photos setting from the database answer", () => {
    expect(toTripExtras({ role: "owner", on: {}, photos_public: true })?.photosPublic).toBe(true)
    expect(toTripExtras({ role: "owner", on: {} })?.photosPublic).toBe(false)
  })

  it("the invite-view route sends packing, expenses and guests only to people on the plan", () => {
    const route = read("app/api/itineraries/[id]/invite-view/route.ts")
    expect(route).toMatch(/onThePlan/)
  })
})
