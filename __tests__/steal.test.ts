import { describe, expect, it } from "vitest"
import { safeRedirectPath, stealHref, stealSignupHref } from "@/lib/steal"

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
