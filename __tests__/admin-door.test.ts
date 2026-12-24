import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"
import { readFileSync } from "node:fs"

const state: { user: { id: string; factors?: { status: string }[] } | null; level: string; profile: { is_admin: boolean; role: string } | null } = { user: null, level: "aal2", profile: null }

vi.mock("@/utils/supabase/middleware", () => ({
  createClient: async (_req: unknown, { verify = true }: { verify?: boolean } = {}) => ({
    supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: state.profile }) }) }) }) },
    response: NextResponse.next(),
    user: verify ? state.user : null,
    level: verify && state.user ? state.level : null,
  }),
}))

import { proxy, config } from "@/proxy"
import { ADMIN_DOOR_COOKIE, adminDoor, doorCookieValue } from "@/lib/admin-door"
import { tokenLevel } from "@/lib/two-step"

const DOOR = "test-only-door-0123456789"
const ask = (path: string, cookie?: string) =>
  proxy(new NextRequest(`https://site.test${path}`, cookie ? { headers: { cookie: `${ADMIN_DOOR_COOKIE}=${cookie}` } } : undefined))
const isNotFound = (res: Response) => (res.headers.get("x-middleware-rewrite") ?? "").endsWith("/no-such-page/here")
const isLetThrough = (res: Response) => res.headers.get("x-middleware-next") === "1"
const ADMIN = { is_admin: true, role: "admin" }
const PERSON = { is_admin: false, role: "user" }

beforeEach(() => {
  vi.stubEnv("ADMIN_DOOR", DOOR)
  state.user = { id: "u1" }
  state.level = "aal2"
  state.profile = ADMIN
})
afterEach(() => vi.unstubAllEnvs())

describe("the admin area's private address", () => {
  it("lets this device in and goes on to /admin", async () => {
    const res = await ask(`/${DOOR}`)
    expect(res.headers.get("location")).toBe("https://site.test/admin")
    const cookie = res.headers.get("set-cookie") ?? ""
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/i)
    expect(cookie).not.toContain(DOOR)
  })

  it("without it, admin pages and routes don't exist, even for an admin", async () => {
    for (const cookie of [undefined, "wrong", DOOR]) {
      expect(isNotFound(await ask("/admin", cookie))).toBe(true)
      expect(isNotFound(await ask("/admin/users", cookie))).toBe(true)
      expect((await ask("/api/admin/stats", cookie)).status).toBe(404)
    }
    expect(config.matcher).toContain("/api/admin/:path*")
  })

  it("with it, an admin gets in, and nobody else does", async () => {
    const cookie = await doorCookieValue(DOOR)
    expect(isLetThrough(await ask("/admin/communications", cookie))).toBe(true)
    expect(isLetThrough(await ask("/api/admin/bulk-email", cookie))).toBe(true)

    state.profile = PERSON
    expect(isNotFound(await ask("/admin", cookie))).toBe(true)
    state.profile = null
    expect(isNotFound(await ask("/admin", cookie))).toBe(true)
    state.user = null
    expect((await ask("/admin", cookie)).headers.get("location")).toBe("https://site.test/auth?redirectTo=%2Fadmin")
  })

  it("a new address ends the old cookies", async () => {
    const old = await doorCookieValue(DOOR)
    vi.stubEnv("ADMIN_DOOR", "another-test-door-987654321")
    expect(isNotFound(await ask("/admin", old))).toBe(true)
  })

  it("with none set, admins still get in and others don't", async () => {
    for (const value of ["", "short", "has spaces in it, sadly"]) {
      vi.stubEnv("ADMIN_DOOR", value)
      expect(adminDoor()).toBeNull()
      state.profile = ADMIN
      expect(isLetThrough(await ask("/admin"))).toBe(true)
      state.profile = PERSON
      expect(isNotFound(await ask("/admin"))).toBe(true)
    }
  })

  it("an admin who hasn't given a code is asked for it, and admin routes refuse", async () => {
    const cookie = await doorCookieValue(DOOR)
    state.level = "aal1"
    expect((await ask("/admin/users?page=2", cookie)).headers.get("location")).toBe("https://site.test/auth/code?next=%2Fadmin%2Fusers%3Fpage%3D2")
    expect((await ask("/api/admin/bulk-email", cookie)).status).toBe(403)
    // The code page is no way to find out that admin is there.
    state.profile = PERSON
    expect(isNotFound(await ask("/admin", cookie))).toBe(true)
  })

  it("anyone else is asked only if they turned it on", async () => {
    state.profile = PERSON
    state.level = "aal1"
    expect(isLetThrough(await ask("/dashboard"))).toBe(true)
    state.user = { id: "u1", factors: [{ status: "unverified" }] }
    expect(isLetThrough(await ask("/dashboard"))).toBe(true)
    state.user = { id: "u1", factors: [{ status: "verified" }] }
    expect((await ask("/dashboard")).headers.get("location")).toBe("https://site.test/auth/code?next=%2Fdashboard")
    expect(isLetThrough(await ask("/auth/code"))).toBe(true)
    state.level = "aal2"
    expect(isLetThrough(await ask("/dashboard"))).toBe(true)
  })

  it("a token without a level, or a broken one, counts as no code", () => {
    const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`
    expect(tokenLevel(token({ aal: "aal2" }))).toBe("aal2")
    for (const bad of [token({ aal: "aal1" }), token({}), "nonsense", "", null, undefined]) expect(tokenLevel(bad)).toBe("aal1")
  })

  it("the admin's email isn't sent to the browser", () => {
    for (const file of ["components/admin/admin-auth-guard.tsx", "proxy.ts", ".env.example"]) {
      expect(readFileSync(file, "utf8")).not.toContain("NEXT_PUBLIC_ADMIN_EMAIL")
    }
  })
})
