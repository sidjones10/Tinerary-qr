import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { resolveOldTripLink } from "@/lib/trip-share"

/**
 * Story 72: a private plan's old readable link leads on to its new random
 * link for people on the plan only (Sid, 11 Dec). The database decides who;
 * the page redirects to whatever it answers, and to nothing else.
 */
const TOKEN = "3f0c9a1e5b7d4c2a8e6f0b1d2c3a4e5f"

function client(data: unknown, error: unknown = null) {
  return { rpc: vi.fn(async () => ({ data, error })) }
}

describe("old private links", () => {
  it("leads on to the plan's random link when the database says so", async () => {
    const c = client(TOKEN)
    expect(await resolveOldTripLink("New-Orleans-Three-Days", c)).toBe(TOKEN)
    expect(c.rpc).toHaveBeenCalledWith("resolve_old_trip_link", { p_slug: "new-orleans-three-days" })
  })

  it("leads nowhere for anyone the database does not name, or on error", async () => {
    expect(await resolveOldTripLink("new-orleans-three-days", client(null))).toBeNull()
    expect(await resolveOldTripLink("new-orleans-three-days", client(null, { message: "x" }))).toBeNull()
  })

  it("never asks about something that is not a link, and never follows an answer that is not one", async () => {
    const c = client(TOKEN)
    expect(await resolveOldTripLink("../admin", c)).toBeNull()
    expect(c.rpc).not.toHaveBeenCalled()
    expect(await resolveOldTripLink("weekend-away", client("//evil.example"))).toBeNull()
  })

  it("story 89 replaced the redirect: every old link opens its plan, so the page no longer asks", () => {
    const page = readFileSync("app/p/[slug]/page.tsx", "utf8")
    expect(page).not.toMatch(/resolveOldTripLink/)
    expect(page).toMatch(/resolveTripAddress/)
  })
})
