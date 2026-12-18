/**
 * Tests for the beta waitlist handler (POST /api/beta-waitlist) and its
 * cleaning helpers. Supabase is mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const insert = vi.fn()
const from = vi.fn(() => ({ insert }))

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ from })),
}))

import { POST } from "@/app/api/beta-waitlist/route"
import { cleanCity, cleanInstagramHandle } from "@/lib/beta-waitlist"

function post(body: unknown, raw = false) {
  return POST(
    new Request("http://localhost/api/beta-waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: raw ? (body as string) : JSON.stringify(body),
    }),
  )
}

describe("cleanInstagramHandle", () => {
  it("strips @, links and case", () => {
    expect(cleanInstagramHandle("@Some.Name")).toBe("some.name")
    expect(cleanInstagramHandle("https://www.instagram.com/some_name/?hl=en")).toBe("some_name")
    expect(cleanInstagramHandle("instagram.com/abc")).toBe("abc")
  })
  it("is null when blank or missing", () => {
    expect(cleanInstagramHandle("  ")).toBeNull()
    expect(cleanInstagramHandle(undefined)).toBeNull()
  })
  it("rejects characters instagram doesn't allow, and handles over 30", () => {
    expect(cleanInstagramHandle("bad handle")).toBe("invalid")
    expect(cleanInstagramHandle("a".repeat(31))).toBe("invalid")
  })
})

describe("cleanCity", () => {
  it("trims, collapses spaces and caps length", () => {
    expect(cleanCity("  san   antonio ")).toBe("san antonio")
    expect(cleanCity("x".repeat(200))).toHaveLength(80)
    expect(cleanCity("")).toBeNull()
    expect(cleanCity(5)).toBeNull()
  })
})

describe("POST /api/beta-waitlist", () => {
  beforeEach(() => {
    insert.mockReset()
    from.mockClear()
    insert.mockResolvedValue({ error: null })
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  it("inserts a cleaned row", async () => {
    const res = await post({
      email: " Sam@Example.COM ",
      instagram: "@Sam.Trips",
      city: " New  Orleans ",
      source: "waitlist:ig",
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(from).toHaveBeenCalledWith("beta_waitlist")
    expect(insert).toHaveBeenCalledWith({
      email: "sam@example.com",
      instagram_handle: "sam.trips",
      city: "New Orleans",
      source: "waitlist:ig",
    })
  })

  it("stores nulls for the optional fields", async () => {
    await post({ email: "sam@example.com" })
    expect(insert).toHaveBeenCalledWith({
      email: "sam@example.com",
      instagram_handle: null,
      city: null,
      source: null,
    })
  })

  it("answers the same for an email already on the list", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "duplicate" } })
    const res = await post({ email: "sam@example.com" })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it("rejects a missing or malformed email without touching the database", async () => {
    expect((await post({ email: "" })).status).toBe(400)
    expect((await post({ email: "nope" })).status).toBe(400)
    expect((await post("{not json", true)).status).toBe(400)
    expect(insert).not.toHaveBeenCalled()
  })

  it("rejects an impossible instagram handle", async () => {
    const res = await post({ email: "sam@example.com", instagram: "has spaces!" })
    expect(res.status).toBe(400)
    expect(insert).not.toHaveBeenCalled()
  })

  it("returns 500 when the insert fails", async () => {
    insert.mockResolvedValue({ error: { code: "42501", message: "denied" } })
    expect((await post({ email: "sam@example.com" })).status).toBe(500)
  })
})
