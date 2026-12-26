import { describe, expect, it } from "vitest"
import { guestShareLine, type TripExpense } from "@/lib/trip-extras"

/**
 * Story 73: a guest who said "i'm in" sees one plain line about money.
 * "your share so far: $X" or "nothing has been split with you yet".
 * Someone who has not said "i'm in" sees no money at all.
 */

const E = { currency: "USD", canEdit: false, addedBy: null, date: "2027-02-07", category: "other" }

/** $2,270 that maya paid and nobody split: one person carries all of it. */
const unsplit: TripExpense[] = [
  { id: "1", title: "Airbnb", amount: 1800, ...E, paid_by: "maya", splits: [] },
  { id: "2", title: "Boat", amount: 470, ...E, paid_by: "maya", splits: [] },
]
const withJo: TripExpense[] = [
  {
    id: "1", title: "Airbnb", amount: 1800, ...E, paid_by: "maya",
    splits: [{ user_id: "maya", amount: 900, paid: true }, { user_id: "jo", amount: 900, paid: false }],
  },
  {
    id: "2", title: "Boat", amount: 470, ...E, paid_by: "jo",
    splits: [{ user_id: "maya", amount: 235, paid: false }, { user_id: "jo", amount: 235, paid: true }],
  },
]

describe("a guest's money line", () => {
  it("never says settled up on $2,270 one person carries", () => {
    expect(guestShareLine(unsplit, "jo", true, "USD")).toBe("nothing has been split with you yet")
    expect(guestShareLine(unsplit, null, true, "USD")).toBe("nothing has been split with you yet")
  })

  it("gives their share so far, whoever paid and whatever was paid back", () => {
    expect(guestShareLine(withJo, "jo", true, "USD")).toBe("your share so far: $1,135.00")
    expect(guestShareLine(withJo.slice(0, 1), "jo", true, "USD")).toBe("your share so far: $900.00")
  })

  it("says nothing is split with them when they are not in any split", () => {
    expect(guestShareLine(withJo, "priya", true, "USD")).toBe("nothing has been split with you yet")
    // A guest with no account is never in a split.
    expect(guestShareLine(withJo, null, true, "USD")).toBe("nothing has been split with you yet")
  })

  it("says nothing is split with them before there are any expenses", () => {
    expect(guestShareLine([], "jo", true, "USD")).toBe("nothing has been split with you yet")
  })

  it("shows no money to someone who has not said i'm in", () => {
    expect(guestShareLine(withJo, null, false, "USD")).toBeNull()
    expect(guestShareLine(withJo, "priya", false, "USD")).toBeNull()
    expect(guestShareLine(unsplit, null, false, "USD")).toBeNull()
  })

  it("still tells someone who left what their share is", () => {
    expect(guestShareLine(withJo, "jo", false, "USD")).toBe("your share so far: $1,135.00")
  })

  it("is one line, with no other figures in it", () => {
    for (const line of [guestShareLine(withJo, "jo", true, "USD"), guestShareLine(unsplit, "jo", true, "USD")]) {
      expect(line).not.toMatch(/\n|settled|total|owe/)
    }
  })
})
