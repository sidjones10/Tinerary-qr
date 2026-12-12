/** Story 90: notes are hidden the same way addresses are. */
import { describe, expect, it } from "vitest"
import { noteMap, shownNote } from "@/lib/stop-notes"

describe("noteMap", () => {
  it("splits stop notes from the plan's own note and skips blanks and junk", () => {
    expect(
      noteMap([
        { activity_id: "a", note: "door code 4471" },
        { activity_id: null, note: "spare key under the mat" },
        { activity_id: "b", note: "  " },
        null,
        { activity_id: "c" },
      ]),
    ).toEqual({ stops: { a: "door code 4471" }, plan: "spare key under the mat" })
    expect(noteMap(null)).toEqual({ stops: {}, plan: null })
  })
})

describe("shownNote", () => {
  it("shows a note the viewer was given", () => {
    expect(shownNote(null, "door code 4471", { listed: true })).toBe("door code 4471")
  })
  it("on a plan listed on discover, never falls back to the column", () => {
    expect(shownNote("door code 4471", null, { listed: true })).toBeNull()
  })
  it("off discover, the column still shows (before migration 130 is live)", () => {
    expect(shownNote("door code 4471", null, { listed: false })).toBe("door code 4471")
    expect(shownNote("  ", null, { listed: false })).toBeNull()
  })
})
