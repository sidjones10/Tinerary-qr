import { describe, expect, it } from "vitest"
import { GUEST_RESPONSES, validateFirstName } from "@/lib/guest-identity"

describe("validateFirstName", () => {
  it("trims and accepts a normal first name", () => {
    expect(validateFirstName("  Maya ")).toEqual({ name: "Maya" })
  })

  it("rejects an empty or whitespace-only name with a worded message", () => {
    for (const raw of ["", "   "]) {
      const result = validateFirstName(raw)
      expect("error" in result && result.error).toMatch(/first name/i)
    }
  })

  it("rejects names longer than 40 characters", () => {
    const result = validateFirstName("x".repeat(41))
    expect("error" in result).toBe(true)
    expect(validateFirstName("x".repeat(40))).toEqual({ name: "x".repeat(40) })
  })
})

describe("GUEST_RESPONSES", () => {
  it("offers exactly in, maybe and can't, matching the database values", () => {
    expect(GUEST_RESPONSES.map((r) => r.value)).toEqual(["going", "maybe", "no"])
  })
})
