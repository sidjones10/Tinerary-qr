import { describe, expect, it } from "vitest"
import { safeRedirectPath, stealAgainHref, stealHref, stealSignupHref, stealStep } from "@/lib/steal"

describe("steal links", () => {
  it("sends sign-up back to the steal page for the same trip", () => {
    expect(stealHref("abc")).toBe("/steal/abc")
    const url = new URL(stealSignupHref("abc"), "https://tinerary.com")
    expect(url.pathname).toBe("/auth")
    expect(url.searchParams.get("tab")).toBe("signup")
    expect(url.searchParams.get("redirectTo")).toBe("/steal/abc")
  })
})

describe("safeRedirectPath", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectPath("/steal/abc")).toBe("/steal/abc")
  })

  it("drops anything that could leave the site", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "steal/abc", "", null, undefined]) {
      expect(safeRedirectPath(bad)).toBeNull()
    }
  })
})

describe("stealing a plan you already stole (story 72)", () => {
  it("asks before copying again, and only copies again when asked to", () => {
    expect(stealStep({ again: false, myCopyId: "copy-1" })).toEqual({ ask: true, copyId: "copy-1" })
    expect(stealStep({ again: false, myCopyId: null })).toEqual({ ask: false })
    expect(stealStep({ again: true, myCopyId: "copy-1" })).toEqual({ ask: false })
  })

  it("'make another copy' comes back to the steal page asking for another", () => {
    const url = new URL(stealAgainHref("abc"), "https://tinerary.com")
    expect(url.pathname).toBe("/steal/abc")
    expect(url.searchParams.get("again")).toBe("1")
  })
})
