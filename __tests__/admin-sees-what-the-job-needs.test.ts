/**
 * Story 81: admins see only what the job needs.
 *
 * - Emails are masked by default, in the API JSON and not just on screen.
 * - "reveal" returns the full address only after the reveal is in the audit log.
 * - Messaging Oversight (general reading of private messages) is gone.
 * - The email log keeps delivery status; message ids and payloads sit behind
 *   "technical details".
 * - No developer setup notes in the admin interface.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { maskEmail, maskEmailsDeep } from "@/lib/mask-email"

// ── mocks for the API routes ─────────────────────────────────────────
const audit: Array<Record<string, any>> = []
let auditWorks = true
vi.mock("@/lib/audit-log", () => ({
  recordAuditLog: vi.fn(async (e: Record<string, unknown>) => {
    if (!auditWorks) return false
    audit.push(e)
    return true
  }),
  writeAuditLog: vi.fn(async () => {}),
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ allowed: true, remaining: 1, resetAt: Date.now() })),
  getClientIp: () => "1.2.3.4",
}))

const ADMIN = { id: "admin-1", email: "sid@tinerary.com" }
let isAdmin = true
const PEOPLE = [
  { id: "u1", name: null, username: "dani", email: "dani@utsa.edu", avatar_url: null, created_at: "2026-12-01T00:00:00Z" },
  { id: "u2", name: "lauren", username: "lauren", email: "laurenmartinez0929@gmail.com", avatar_url: null, created_at: "2026-12-02T00:00:00Z" },
]
const LOGS = [
  { id: "log-1", recipient_email: "dani@utsa.edu", email_type: "welcome", subject: "you're in", resend_id: "re_abc", error_message: null, metadata: { to: "dani@utsa.edu" } },
]
const WAITLIST = [
  { id: "w1", email: "sam@example.com", instagram_handle: "sam.trips", city: "san antonio", source: "waitlist:ig-bio", created_at: "2026-12-20T00:00:00Z", invited_at: null },
  { id: "w2", email: "kai@example.org", instagram_handle: null, city: "write kai@example.org", source: "waitlist", created_at: "2026-12-19T00:00:00Z", invited_at: null },
]

// A chainable fake of the service-role client: every query resolves to rows.
function fakeDb() {
  return {
    from(name: string) {
      const filters: Array<(r: any) => boolean> = []
      let head = false
      const rows = () => {
        if (head) return []
        const src: any[] = name === "profiles" ? PEOPLE : name === "email_logs" ? LOGS : name === "beta_waitlist" ? WAITLIST : []
        return src.filter((r) => filters.every((f) => f(r)))
      }
      const q: any = {
        select: (_: string, opts?: { head?: boolean }) => {
          head = !!opts?.head
          return q
        },
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
        in: () => q, gte: () => q, lt: () => q, not: () => q, order: () => q, limit: () => q, range: () => q,
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        single: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({ data: rows(), error: null, count: head ? 0 : rows().length }).then(res),
      }
      return q
    },
  }
}

vi.mock("@/lib/auth/require-admin", async () => {
  const { NextResponse } = await import("next/server")
  return {
    requireAdmin: vi.fn(async () =>
      isAdmin
        ? { ok: true, user: ADMIN, adminClient: fakeDb() }
        : { ok: false, response: NextResponse.json({ error: "Admin access required" }, { status: 403 }) },
    ),
    getAdminClient: vi.fn(async () =>
      isAdmin
        ? { adminClient: fakeDb() }
        : { error: NextResponse.json({ error: "Admin access required" }, { status: 403 }) },
    ),
  }
})

// /api/admin/stats checks the admin itself.
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: ADMIN } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { is_admin: true } }) }) }) }),
    // Story 80: the counts come from admin_metrics() and friends.
    rpc: async () => ({ data: [], error: null }),
  })),
  createServiceRoleClient: vi.fn(() => fakeDb()),
}))
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => fakeDb()) }))

beforeEach(() => {
  audit.length = 0
  auditWorks = true
  isAdmin = true
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test"
  vi.spyOn(console, "error").mockImplementation(() => {})
})

const FULL = /[A-Za-z0-9._%+\-]{2,}@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/

function reveal(body: unknown) {
  return import("@/app/api/admin/reveal-email/route").then(({ POST }) =>
    POST(new Request("http://localhost/api/admin/reveal-email", { method: "POST", body: JSON.stringify(body) })),
  )
}

describe("masking", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("dani@utsa.edu")).toBe("d•••@utsa.edu")
    expect(maskEmail("laurenmartinez0929@gmail.com")).toBe("l•••@gmail.com")
    expect(maskEmail("")).toBe("")
    expect(maskEmail(null)).toBe("")
  })

  it("masks every address anywhere in a response, including name fallbacks", () => {
    const out = maskEmailsDeep({
      a: [{ reporter: { name: "dani@utsa.edu", email: "dani@utsa.edu" } }],
      note: "sent to ben@example.com and cat@example.org",
      n: 3,
      nil: null,
    })
    expect(JSON.stringify(out)).not.toMatch(FULL)
    expect(out.note).toBe("sent to b•••@example.com and c•••@example.org")
    expect(out.n).toBe(3)
  })
})

describe("the admin front page", () => {
  it("gets no full email address from /api/admin/stats", async () => {
    const { GET } = await import("@/app/api/admin/stats/route")
    const res = await GET(new Request("http://localhost/api/admin/stats?timeRange=30d") as any)
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(text).toContain("d•••@utsa.edu")
    expect(text).not.toMatch(FULL)
  })
})

describe("reveal", () => {
  it("returns the full address and writes who, what and whom to the audit log", async () => {
    const res = await reveal({ userId: "u1" })
    expect(res.status).toBe(200)
    expect((await res.json()).email).toBe("dani@utsa.edu")
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({
      actor_id: ADMIN.id,
      action: "email_revealed",
      target_id: "u1",
      metadata: { target_type: "user", target_label: "@dani" },
    })
  })

  it("can reveal the recipient of one logged email", async () => {
    const res = await reveal({ emailLogId: "log-1" })
    expect((await res.json()).email).toBe("dani@utsa.edu")
    expect(audit[0]).toMatchObject({ action: "email_revealed", target_id: "log-1", metadata: { target_type: "email_log" } })
  })

  it("keeps the address hidden if the reveal can't be logged", async () => {
    auditWorks = false
    const res = await reveal({ userId: "u1" })
    expect(res.status).toBe(503)
    expect(await res.text()).not.toContain("dani@utsa.edu")
  })

  it("is refused for non-admins", async () => {
    isAdmin = false
    const res = await reveal({ userId: "u1" })
    expect(res.status).toBe(403)
    expect(audit).toHaveLength(0)
  })
})

describe("the beta waitlist", () => {
  const list = () =>
    import("@/app/api/admin/waitlist/route").then(({ GET }) => GET(new Request("http://localhost/api/admin/waitlist")))

  it("gives admins the people and where they came from, with every address masked", async () => {
    const res = await list()
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toMatch(FULL)
    const data = JSON.parse(text)
    expect(data.people[0]).toMatchObject({ email: "s•••@example.com", instagram_handle: "sam.trips", city: "san antonio" })
    expect(data.bySource).toEqual([
      { source: "waitlist:ig-bio", count: 1 },
      { source: "waitlist", count: 1 },
    ])
  })

  it("is refused for non-admins, list and reveal", async () => {
    isAdmin = false
    const res = await list()
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain("example.com")
    expect((await reveal({ waitlistId: "w1" })).status).toBe(403)
    expect(audit).toHaveLength(0)
  })

  it("reveals one address and logs it, without the address in the log", async () => {
    const res = await reveal({ waitlistId: "w1" })
    expect((await res.json()).email).toBe("sam@example.com")
    expect(audit[0]).toMatchObject({ action: "email_revealed", target_id: "w1", metadata: { target_type: "waitlist" } })
    expect(JSON.stringify(audit[0])).not.toContain("sam@example.com")
  })

  it("won't reveal two targets at once", async () => {
    expect((await reveal({ waitlistId: "w1", userId: "u1" })).status).toBe(400)
  })
})

describe("email log technical details", () => {
  it("loads the message id and payload for one email, addresses still masked", async () => {
    const { GET } = await import("@/app/api/admin/email-logs/route")
    const res = await GET(new Request("http://localhost/api/admin/email-logs?id=log-1"))
    const data = await res.json()
    expect(data.messageId).toBe("re_abc")
    expect(JSON.stringify(data)).not.toMatch(FULL)
  })

  it("the list reads the masked view and hides ids behind a toggle", () => {
    const page = readFileSync("app/admin/communications/page.tsx", "utf8")
    expect(page).not.toMatch(/from\("email_logs"\)/)
    expect(page).toMatch(/from\("admin_email_logs"\)/)
    expect(page).not.toMatch(/resend_id/)
    expect(page).toContain("technical details")
  })
})

describe("admin API routes", () => {
  // Routes that read people or the email log hand back masked addresses.
  // Left out: routes that send email to the admin's own address or to
  // recipients the server reads itself, and the audit log route (story 79
  // returns no addresses there at all).
  const EXEMPT = new Set([
    "reveal-email", "email-logs", "send-email", "bulk-email", "test-email", "email-preview", "audit-log",
  ])
  const dir = "app/api/admin"
  const routes = readdirSync(dir).filter((d) => existsSync(path.join(dir, d, "route.ts")))

  for (const name of routes) {
    const src = readFileSync(path.join(dir, name, "route.ts"), "utf8")
    const readsEmails = /\bemail\b|email_logs/.test(src.replace(/\/\/.*$/gm, ""))
    if (!readsEmails || EXEMPT.has(name)) continue
    it(`/api/admin/${name} masks addresses in what it returns`, () => {
      expect(src).toContain("maskEmailsDeep(")
    })
  }
})

describe("messaging oversight", () => {
  it("is removed: no page and no route that reads private messages", () => {
    expect(existsSync("app/admin/messaging/page.tsx")).toBe(false)
    expect(existsSync("app/api/admin/messaging/route.ts")).toBe(false)
    for (const name of readdirSync("app/api/admin")) {
      const f = path.join("app/api/admin", name, "route.ts")
      if (existsSync(f)) expect(readFileSync(f, "utf8"), f).not.toMatch(/from\(["']messages["']\)/)
    }
  })
})

describe("developer setup notes", () => {
  it("are not in the admin interface", () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else if (p.endsWith(".tsx")) files.push(p)
      }
    }
    walk("app/admin")
    walk("components/admin")
    const notes = [/RESEND_WEBHOOK_SECRET/, /NEXT_PUBLIC_SUPABASE_URL/, /SUPABASE_ANON_KEY/, /Resend Dashboard/, /logError\(\)/, /Environment Information/]
    for (const f of files) {
      const src = readFileSync(f, "utf8")
      for (const n of notes) expect(src, `${f} has ${n}`).not.toMatch(n)
    }
  })
})

describe("sending still uses the real addresses", () => {
  it("send-email and bulk recipients read profiles with the service role, not the masked view", () => {
    expect(readFileSync("app/api/admin/send-email/route.ts", "utf8")).not.toContain('from("admin_profiles")')
    expect(readFileSync("lib/bulk-email.ts", "utf8")).not.toContain('from("admin_profiles")')
  })
})
