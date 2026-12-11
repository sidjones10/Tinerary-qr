import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isPrivateTripLink, isTripSlug, tripPath } from "@/lib/trip-link"
import { linkKey, linkSlug, tooManyTriesResponse, tripLinkAllowed, visitorIp } from "@/lib/trip-link-gate"

const TOKEN = "3f0c9a1e5b7d4c2a8e6f0b1d2c3a4e5f"
const ID = "1a2b3c4d-0000-4000-8000-000000000000"

describe("private links", () => {
  it("a random link is a usable address with no words in it", () => {
    expect(isPrivateTripLink(TOKEN)).toBe(true)
    expect(TOKEN.length).toBeGreaterThanOrEqual(16)
    expect(isTripSlug(TOKEN)).toBe(true)
    expect(tripPath({ id: ID, slug: TOKEN })).toBe(`/p/${TOKEN}`)
    for (const readable of ["weekend-away", "girls-night", "3-days-in-nyc"]) expect(isPrivateTripLink(readable)).toBe(false)
  })

  it("the database, not the app, decides the link", () => {
    const sql = readFileSync("supabase/migrations/105_private_links.sql", "utf8")
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON itineraries/)
    expect(sql).toMatch(/gen_random_uuid\(\)/)
    // Only the server may ask the gate.
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.trip_link_gate\(text, text\) FROM PUBLIC, anon, authenticated/)
  })
})

describe("the /p/ gate", () => {
  const headers = (ip: string) => new Headers({ "x-real-ip": ip })

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("only looks at /p/<link>", () => {
    expect(linkSlug("/p/weekend-away")).toBe("weekend-away")
    expect(linkSlug("/p/Weekend-Away/")).toBe("weekend-away")
    expect(linkSlug(`/p/${TOKEN}`)).toBe(TOKEN)
    expect(linkSlug("/p/%2e%2e")).toBe("..")
    expect(linkSlug("/p/" + "x".repeat(500))).toHaveLength(80)
    for (const other of ["/", "/p", "/p/", "/p/a/b", "/poll/x", "/event/" + ID, "/start"]) expect(linkSlug(other), other).toBeNull()
  })

  it("knows the visitor by the address the host reports", () => {
    expect(visitorIp(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }))).toBe("203.0.113.7")
    expect(visitorIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1")
    expect(visitorIp(new Headers())).toBe("unknown")
  })

  it("sends a hash of the address, never the address", async () => {
    const fetcher = vi.fn(async () => new Response("true"))
    await tripLinkAllowed(headers("203.0.113.7"), "weekend-away", fetcher as unknown as typeof fetch)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://db.example/rest/v1/rpc/trip_link_gate")
    const body = JSON.parse(String(init.body))
    expect(body.p_slug).toBe("weekend-away")
    expect(body.p_key).toMatch(/^[0-9a-f]{64}$/)
    expect(body.p_key).toBe(await linkKey("203.0.113.7"))
    expect(body.p_key).not.toBe(await linkKey("203.0.113.8"))
    expect(String(init.body)).not.toContain("203.0.113.7")
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer service-key")
  })

  it("turns the visitor away only when the database says so", async () => {
    const answer = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch
    expect(await tripLinkAllowed(headers("1.1.1.1"), "x", answer("true"))).toBe(true)
    expect(await tripLinkAllowed(headers("1.1.1.1"), "x", answer("false"))).toBe(false)
  })

  it("lets everyone through when the counter cannot be reached", async () => {
    const down = (async () => { throw new Error("network") }) as unknown as typeof fetch
    const broken = (async () => new Response("oops", { status: 500 })) as unknown as typeof fetch
    expect(await tripLinkAllowed(headers("1.1.1.1"), "x", down)).toBe(true)
    expect(await tripLinkAllowed(headers("1.1.1.1"), "x", broken)).toBe(true)
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")
    const never = vi.fn()
    expect(await tripLinkAllowed(headers("1.1.1.1"), "x", never as unknown as typeof fetch)).toBe(true)
    expect(never).not.toHaveBeenCalled()
  })

  it("answers 429, in lowercase, and says when to come back", async () => {
    const res = tooManyTriesResponse()
    expect(res.status).toBe(429)
    expect(res.headers.get("retry-after")).toBe("600")
    expect(res.headers.get("cache-control")).toBe("no-store")
    const text = (await res.text()).replace(/<style[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ")
    expect(text).toContain("too many tries")
    expect(text).toBe(text.toLowerCase())
  })

  it("is asked by the proxy before anything else", () => {
    const proxy = readFileSync("proxy.ts", "utf8")
    expect(proxy.indexOf("tripLinkAllowed(")).toBeGreaterThan(0)
    expect(proxy.indexOf("tripLinkAllowed(")).toBeLessThan(proxy.indexOf("createClient(req"))
  })
})
