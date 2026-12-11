import { describe, expect, it } from "vitest"
import { tidyFirstName, validateFirstName } from "@/lib/guest-identity"
import { answerLabel, duplicateNote, toGuestAnswers } from "@/lib/guest-answers"

/** Story 56: guest answers can't be padded. */

describe("a first name", () => {
  it("is trimmed and its whitespace collapsed", () => {
    expect(tidyFirstName("  test   priya \n")).toBe("test priya")
    expect(tidyFirstName("Mary\tAnn")).toBe("Mary Ann")
    expect(validateFirstName("  test   priya ")).toEqual({ name: "test priya" })
  })

  it("is limited to 40 characters, counted after tidying", () => {
    expect(validateFirstName(`${"a".repeat(20)}      ${"b".repeat(19)}`)).toEqual({ name: `${"a".repeat(20)} ${"b".repeat(19)}` })
    expect("error" in validateFirstName("a".repeat(41))).toBe(true)
    expect("error" in validateFirstName(" \t \n ")).toBe(true)
  })
})

describe("the organiser's list", () => {
  const rows = toGuestAnswers([
    { id: "1", first_name: "test priya", response: "going", possible_duplicate: true },
    { id: "2", first_name: "Test Priya", response: "maybe", possible_duplicate: true },
    { id: "3", first_name: "Dev", response: "no", possible_duplicate: false },
    { first_name: "no id" },
    null,
  ])

  it("keeps names as typed and reads the mark", () => {
    expect(rows.map((r) => r.first_name)).toEqual(["test priya", "Test Priya", "Dev"])
    expect(rows.map((r) => r.possibleDuplicate)).toEqual([true, true, false])
    expect(rows.map((r) => answerLabel(r.response))).toEqual(["in", "maybe", "can’t"])
  })

  it("says how many share a name, and nothing when none do", () => {
    expect(duplicateNote(rows)).toMatch(/^2 answers use the same name from different devices\./)
    expect(duplicateNote(rows.slice(2))).toBe("")
    expect(toGuestAnswers(null)).toEqual([])
  })
})
