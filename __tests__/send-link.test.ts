import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { arrivalPath, cleanEmail, safeNext, sendLinkErrorText } from "@/lib/send-link"

describe("send the link, signed out", () => {
  it("takes an email address as typed, and stores it trimmed and lowercase", () => {
    expect(cleanEmail("  Sam.McAllister@Example.COM ")).toBe("sam.mcallister@example.com")
    for (const bad of ["", "sam", "sam@", "@example.com", "sam@example", "a b@example.com", null, 7, "x".repeat(250) + "@example.com"]) {
      expect(cleanEmail(bad), String(bad)).toBeNull()
    }
  })

  it("comes back to the editor about to send, with the waiting plan's token when there is one", () => {
    expect(arrivalPath("event")).toBe("/start/plan?type=event&send=1")
    expect(arrivalPath("trip", "abc123")).toBe("/start/plan?type=trip&send=1&claim=abc123")
    expect(arrivalPath("anything else")).toBe("/start/plan?type=event&send=1")
  })

  it("an emailed link only ever lands on this site", () => {
    expect(safeNext("/start/plan?type=event&send=1")).toBe("/start/plan?type=event&send=1")
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      expect(safeNext(bad)).toBe("/dashboard")
    }
  })

  it("says what went wrong in lowercase", () => {
    for (const reason of ["email", "busy", "mail", "other"] as const) {
      const text = sendLinkErrorText(reason)
      expect(text).toBe(text.toLowerCase())
      expect(text.length).toBeGreaterThan(10)
    }
  })

  it("asks for an email and nothing else", () => {
    const gate = readFileSync("components/start/send-gate.tsx", "utf8")
    expect(gate.match(/<input/g)).toHaveLength(1)
    expect(gate).toMatch(/type="email"/)
    expect(gate).not.toMatch(/type="password"|Checkbox|date of birth|<select/i)
  })

  it("the editor no longer sends a signed-out person to the sign-up page", () => {
    const editor = readFileSync("components/start/plan-editor.tsx", "utf8")
    expect(editor).not.toMatch(/tab=signup/)
    expect(editor).toMatch(/<SendGate/)
  })

  it("never signs anyone in to an account that already exists on the say-so of a typed address", () => {
    const route = readFileSync("app/api/start/send-link/route.ts", "utf8")
    // verifyOtp (the on-the-spot sign-in) only appears inside the branch for a freshly made account.
    const made = route.indexOf("if (created?.user && !createError)")
    const existing = route.indexOf("// The address has an account.")
    const signIn = route.indexOf("verifyOtp(")
    expect(made).toBeGreaterThan(0)
    expect(signIn).toBeGreaterThan(made)
    expect(signIn).toBeLessThan(existing)
    expect(route.indexOf("verifyOtp(", existing)).toBe(-1)
  })
})
