/**
 * Tests for the email signup handler (POST /api/founders-list).
 *
 * Supabase is mocked: these cover what the handler sends to the database and
 * how it maps each database outcome to the response the signup form reads.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const insert = vi.fn()
const from = vi.fn(() => ({ insert }))

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ from })),
}))

import { POST } from "@/app/api/founders-list/route"

function post(body: unknown, raw = false) {
  return POST(
    new Request("http://localhost/api/founders-list", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: raw ? (body as string) : JSON.stringify(body),
    }),
  )
}

describe("POST /api/founders-list", () => {
  beforeEach(() => {
    insert.mockReset()
    from.mockClear()
    insert.mockResolvedValue({ error: null })
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  it("inserts a normalised row and reports it as joined", async () => {
    const res = await post({ email: "  Sam@Example.COM ", source: "homepage", referrer: "https://x.test/" })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, status: "joined" })
    expect(from).toHaveBeenCalledWith("founders_list")
    expect(insert).toHaveBeenCalledWith({
      email: "sam@example.com",
      source: "homepage",
      referrer: "https://x.test/",
    })
  })

  it("stores null source and referrer when they are missing", async () => {
    await post({ email: "sam@example.com" })
    expect(insert).toHaveBeenCalledWith({ email: "sam@example.com", source: null, referrer: null })
  })

  it("truncates over-long source and referrer", async () => {
    await post({ email: "sam@example.com", source: "s".repeat(300), referrer: "r".repeat(900) })
    const row = insert.mock.calls[0][0]
    expect(row.source).toHaveLength(100)
    expect(row.referrer).toHaveLength(500)
  })

  it("treats a duplicate email as a friendly success, not an error", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "duplicate key" } })
    const res = await post({ email: "sam@example.com" })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, status: "already" })
  })

  it.each([
    ["missing", {}],
    ["empty", { email: "   " }],
    ["not a string", { email: 42 }],
  ])("rejects a %s email without touching the database", async (_label, body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/email/i)
    expect(insert).not.toHaveBeenCalled()
  })

  it.each(["nope", "a@b", "a b@c.com", "@c.com", `${"x".repeat(250)}@c.com`])(
    "rejects the malformed email %s in words",
    async (email) => {
      const res = await post({ email })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/doesn't look like an email/i)
      expect(insert).not.toHaveBeenCalled()
    },
  )

  it("rejects a body that is not JSON", async () => {
    const res = await post("not json", true)
    expect(res.status).toBe(400)
    expect(insert).not.toHaveBeenCalled()
  })

  it("returns a worded 500 when the insert fails", async () => {
    insert.mockResolvedValue({ error: { code: "42501", message: "permission denied" } })
    const res = await post({ email: "sam@example.com" })

    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.ok).toBeUndefined()
    expect(json.error).toMatch(/couldn't save your email/i)
    // Database detail must not leak to the visitor.
    expect(json.error).not.toMatch(/permission/i)
  })

  it("returns a worded 500 when the database client throws", async () => {
    insert.mockRejectedValue(new Error("fetch failed"))
    const res = await post({ email: "sam@example.com" })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/couldn't save your email/i)
  })
})
