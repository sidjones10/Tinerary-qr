import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }))

import { authorDisplayName, authorHref, followSignupHref } from "@/lib/author-profile"

describe("author profile links", () => {
  it("uses the account id so the URL survives a rename", () => {
    expect(authorHref("8d39c90f-6e62-42fe-85cd-76c2ef476dca")).toBe("/user/8d39c90f-6e62-42fe-85cd-76c2ef476dca")
  })

  it("sends a guest who taps Follow to sign up and back to the profile", () => {
    expect(followSignupHref("abc")).toBe("/auth?tab=signup&redirectTo=%2Fuser%2Fabc")
  })

  it("falls back from name to username to a neutral label", () => {
    expect(authorDisplayName({ name: " Maya ", username: "maya" })).toBe("Maya")
    expect(authorDisplayName({ name: "", username: "maya" })).toBe("maya")
    expect(authorDisplayName({ name: null, username: null })).toBe("Tinerary traveler")
  })
})
