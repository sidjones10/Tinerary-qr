import { describe, expect, it } from "vitest"
import { ageOn, birthDateTyping, parseBirthDate } from "@/lib/age"

const TODAY = new Date("2026-12-24T12:00:00Z")

describe("the date of birth on the save and steal screen (story 94)", () => {
  it("reads month, day, year", () => {
    expect(parseBirthDate("07/04/2001", TODAY)).toBe("2001-07-04")
    expect(parseBirthDate(" 7/4/2001 ", TODAY)).toBe("2001-07-04")
    expect(parseBirthDate("02/29/2004", TODAY)).toBe("2004-02-29")
  })

  it("refuses what isn't a real past date", () => {
    for (const bad of ["", "07/04", "13/01/2001", "02/30/2001", "02/29/2003", "07/04/01", "01/01/1899", "12/25/2026", "2001-07-04", null, 7]) {
      expect(parseBirthDate(bad, TODAY), String(bad)).toBeNull()
    }
  })

  it("turns 18 on the birthday, not the day before", () => {
    expect(ageOn("2008-12-24", TODAY)).toBe(18)
    expect(ageOn("2008-12-25", TODAY)).toBe(17)
    expect(ageOn("2001-07-04", TODAY)).toBe(25)
  })

  it("adds the slashes while typing, and lets them be deleted", () => {
    const type = (keys: string) => [...keys].reduce((value, key) => birthDateTyping(value + key, value), "")
    expect(type("07042001")).toBe("07/04/2001")
    expect(type("07/04/2001")).toBe("07/04/2001")
    expect(type("7/4/2001")).toBe("7/4/2001")
    expect(birthDateTyping("07", "07/")).toBe("07")
  })
})
