import { describe, expect, it, vi } from "vitest"
import { needsUser } from "@/lib/proxy-routes"
import { PHASE_2_ROUTES } from "@/lib/phase2"
import { nameFromProfile, shareLookups } from "@/lib/profile-name"

describe("needsUser", () => {
  it("does not hold home or a shared page behind an account check", () => {
    for (const path of ["/", "/p/nyc", "/discover", "/start", "/notifications", "/privacy", "/terms", "/auth/callback"]) {
      expect(needsUser(path, false)).toBe(false)
    }
  })

  it("checks the account on every page that turns people away", () => {
    for (const path of ["/dashboard", "/profile", "/profile/edit", "/create", "/settings", "/settings/account", "/my-events", "/saved", "/auth"]) {
      expect(needsUser(path, false)).toBe(true)
    }
  })

  it("checks the account on phase 2 pages only while they are gated", () => {
    for (const path of PHASE_2_ROUTES) {
      expect(needsUser(path, false)).toBe(true)
      expect(needsUser(path, true)).toBe(false)
    }
  })
})

describe("shareLookups", () => {
  it("makes one request when three callers ask together", async () => {
    const lookup = vi.fn(async (id: string) => `name of ${id}`)
    const shared = shareLookups(lookup, 5000, () => 0)
    const all = await Promise.all([shared("a"), shared("a"), shared("a")])
    expect(all).toEqual(["name of a", "name of a", "name of a"])
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it("asks separately for a different person", async () => {
    const lookup = vi.fn(async (id: string) => id)
    const shared = shareLookups(lookup, 5000, () => 0)
    await Promise.all([shared("a"), shared("b")])
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it("asks again once the answer is old, so an edited name shows", async () => {
    let clock = 0
    const lookup = vi.fn(async () => "x")
    const shared = shareLookups(lookup, 5000, () => clock)
    await shared("a")
    clock = 4999
    await shared("a")
    expect(lookup).toHaveBeenCalledTimes(1)
    clock = 5000
    await shared("a")
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it("does not keep a failure", async () => {
    const lookup = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok")
    const shared = shareLookups(lookup, 5000, () => 0)
    await expect(shared("a")).rejects.toThrow("down")
    await expect(shared("a")).resolves.toBe("ok")
  })
})

describe("nameFromProfile", () => {
  it("prefers the name, then the username, and keeps the capitalisation", () => {
    expect(nameFromProfile({ name: " Winston Bishopp ", username: "wb" })).toBe("Winston Bishopp")
    expect(nameFromProfile({ name: "", username: "wb" })).toBe("wb")
    expect(nameFromProfile(null)).toBe("")
  })
})
