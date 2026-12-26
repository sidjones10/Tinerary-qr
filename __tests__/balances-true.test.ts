import { describe, expect, it } from "vitest"
import {
  balanceLine,
  everyoneBalances,
  settleLine,
  viewerIsIn,
  type TripExpense,
  type TripExtras,
} from "@/lib/trip-extras"

/** Story 59: a balance line never says something false. */

const E = { currency: "USD", canEdit: false, addedBy: null, date: "2027-02-07", category: "other" }
const people = [
  { id: "maya", name: "Maya", going: true },
  { id: "jo", name: "Jo", going: true },
  { id: "priya", name: "Priya", going: true },
]

/** $2,270 that someone paid and nobody split. */
const unsplit: TripExpense[] = [
  { id: "1", title: "Airbnb", amount: 1800, ...E, paid_by: "maya", splits: [] },
  { id: "2", title: "Boat", amount: 470, ...E, paid_by: "maya", splits: [] },
]
/** Split between maya and jo only. */
const mayaAndJo: TripExpense[] = [
  {
    id: "1", title: "Airbnb", amount: 1800, ...E, paid_by: "maya",
    splits: [{ user_id: "maya", amount: 900, paid: true }, { user_id: "jo", amount: 900, paid: false }],
  },
]
const joPaidBack = [{ id: "p", from: "jo", to: "maya", amount: 900, at: "", canUndo: false }]

describe("your balance", () => {
  it("is not there at all for someone who has not said i'm in", () => {
    expect(balanceLine(unsplit, [], null, false, "USD")).toBeNull()
    expect(balanceLine(mayaAndJo, [], "priya", false, "USD")).toBeNull()
  })

  it("still tells someone who left what they owe", () => {
    expect(balanceLine(mayaAndJo, [], "jo", false, "USD")?.headline).toBe("you owe $900.00")
  })

  it("says nothing has been split when nothing has", () => {
    const line = balanceLine(unsplit, [], "jo", true, "USD")
    expect(line?.headline).toBe("nothing has been split yet")
    expect(line?.headline).not.toMatch(/settled/)
    expect(balanceLine(unsplit, [], null, true, "USD")?.headline).toBe("nothing has been split yet")
  })

  it("says so when none of it is split with this person", () => {
    expect(balanceLine(mayaAndJo, [], "priya", true, "USD")?.headline).toBe("none of this is split with you")
    // A guest with no account can never be in a split.
    const guest = balanceLine(mayaAndJo, [], null, true, "USD")
    expect(guest?.headline).toBe("none of this is split with you")
    expect(guest?.detail).toMatch(/account/)
    // Not even once the others have squared up.
    expect(balanceLine(mayaAndJo, joPaidBack, "priya", true, "USD")?.headline).toBe("none of this is split with you")
  })

  it("says settled up only when this person is in a split and owes nothing", () => {
    expect(balanceLine(mayaAndJo, [], "jo", true, "USD")?.headline).toBe("you owe $900.00")
    expect(balanceLine(mayaAndJo, [], "maya", true, "USD")?.headline).toBe("you are owed $900.00")
    expect(balanceLine(mayaAndJo, joPaidBack, "jo", true, "USD")?.headline).toBe("you’re settled up")
  })

  it("says no expenses yet when there are none", () => {
    expect(balanceLine([], [], "jo", true, "USD")?.headline).toBe("no expenses yet")
  })
})

describe("to settle up", () => {
  it("never says settled up over expenses nobody split", () => {
    expect(settleLine(unsplit, [])).toBe("nothing has been split yet, so there is nothing to settle.")
    expect(settleLine([], [])).toBe("no expenses yet.")
  })

  it("says settled up once what was split is paid back", () => {
    expect(settleLine(mayaAndJo, [])).toBeNull()
    expect(settleLine(mayaAndJo, joPaidBack)).toBe("everyone’s settled up.")
  })

  it("names what is still not split", () => {
    expect(settleLine([...mayaAndJo, unsplit[1]], joPaidBack)).toBe(
      "everyone’s settled up on what has been split. 1 expense isn’t split yet.",
    )
    expect(balanceLine([...mayaAndJo, ...unsplit], joPaidBack, "jo", true, "USD")?.detail).toMatch(
      /2 expenses aren’t split yet\.$/,
    )
  })

  it("does not call someone settled who is in no split", () => {
    const rows = everyoneBalances(mayaAndJo, joPaidBack, people, "maya", "USD")
    expect(rows.find((r) => r.id === "jo")?.net).toBe("settled")
    expect(rows.find((r) => r.id === "priya")?.net).toBe("not in a split")
  })
})

describe("who has said i'm in", () => {
  const extras = (over: Partial<TripExtras>): TripExtras => ({
    canAddExpense: false, canPost: false, canWritePacking: false, role: "group", you: null, onDiscover: false, photosPublic: false, currency: "USD",
    on: { photos: false, packing: false, expenses: true, comments: false }, people, ...over,
  })

  it("knows the owner, people going, and guests by their answer", () => {
    expect(viewerIsIn(extras({ role: "owner", you: "maya" }), null)).toBe(true)
    expect(viewerIsIn(extras({ you: "jo" }), null)).toBe(true)
    expect(viewerIsIn(extras({ you: "sam" }), "maybe")).toBe(false)
    expect(viewerIsIn(extras({ you: null }), "going")).toBe(true)
    expect(viewerIsIn(extras({ you: null }), "maybe")).toBe(false)
    expect(viewerIsIn(extras({ you: null }), null)).toBe(false)
  })
})
