import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * A sign-in link sent to an address with no account yet.
 *
 * generateLink({ type: "magiclink" }) makes the account when the address is
 * new, and then the token it hands back is a sign-up token, not a magic-link
 * one. Supabase only finds a sign-up token when it is checked as "signup" or
 * "email"; checked as "magiclink" it answers "one-time token not found", and
 * the person saw "that link has expired or was already used" on the first
 * click (12 dec 2026). This fake follows the same rule.
 */
const tokens = new Map<string, "signup" | "magiclink" | "recovery">()
const asked: string[] = []

function verifyOtp({ type, token_hash }: { type: string; token_hash: string }) {
  asked.push(type)
  const kind = tokens.get(token_hash)
  const finds =
    (kind === "signup" && (type === "signup" || type === "email")) ||
    (kind === "magiclink" && (type === "magiclink" || type === "email")) ||
    (kind === "recovery" && (type === "recovery" || type === "email"))
  if (!finds) return Promise.resolve({ data: { session: null, user: null }, error: { code: "otp_expired" } })
  tokens.delete(token_hash)
  return Promise.resolve({ data: { session: { access_token: "a" }, user: { id: "u1", app_metadata: {} } }, error: null })
}

vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ auth: { verifyOtp } }) }))
vi.mock("@/lib/server/admin-client", () => ({ adminClient: () => null }))

import { GET } from "@/app/auth/confirm/route"

const open = (query: string) => GET(new Request(`https://www.tinerary.com/auth/confirm?${query}`))

describe("emailed sign-in link", () => {
  beforeEach(() => {
    tokens.clear()
    asked.length = 0
  })

  it("signs in a brand-new address on the first click", async () => {
    tokens.set("new", "signup")
    const res = await open("token_hash=new&next=%2Fdashboard")
    expect(res.headers.get("location")).toBe("https://www.tinerary.com/dashboard")
  })

  it("still signs in an address that already has an account", async () => {
    tokens.set("known", "magiclink")
    const res = await open("token_hash=known&next=%2Fdashboard")
    expect(res.headers.get("location")).toBe("https://www.tinerary.com/dashboard")
  })

  it("says expired only when the link really is spent", async () => {
    tokens.set("once", "magiclink")
    await open("token_hash=once")
    const again = await open("token_hash=once")
    expect(again.headers.get("location")).toMatch(/\/auth\?message=that%20link%20has%20expired/)
  })

  it("keeps password reset links on the new-password page", async () => {
    tokens.set("reset", "recovery")
    const res = await open("token_hash=reset&type=recovery")
    expect(res.headers.get("location")).toBe("https://www.tinerary.com/auth/reset-password")
  })
})
