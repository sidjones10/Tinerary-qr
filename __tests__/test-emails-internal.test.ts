/**
 * Story 48: test emails stay internal.
 *
 * - "email test successful" and the test reminder can be sent only by an
 *   admin, only to that admin's own address, and never from a public route.
 * - The diagnostics block reports the real environment ("production" on the
 *   live site), never "unknown".
 * - The admin email preview stays admin-only and renders the templates the
 *   app actually sends (so story 41's new layout shows up there by itself),
 *   without sending or logging anything.
 *
 * Resend, Supabase, the admin check and the audit log are mocked: nothing
 * here can send a real email.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync, readdirSync, statSync } from "fs"
import path from "path"

// ── mocks ─────────────────────────────────────────────────────────────
const resendSend = vi.fn(async (_msg: Record<string, unknown>) => ({ data: { id: "re_123" }, error: null }))
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: (msg: Record<string, unknown>) => resendSend(msg) }
  },
}))

// logEmail() writes email_logs through a service-role client; previews must never reach it.
const supabaseInsert = vi.fn(async () => ({ error: null }))
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => {
      const q: any = {
        insert: supabaseInsert,
        select: () => q,
        eq: () => q,
        in: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res),
      }
      return q
    },
  }),
}))

const ADMIN = { id: "admin-1", email: "Sid@Example.com" }
// Story 50: test sends check email_suppressions too.
let suppressed: string[] = []
const suppressionDb = {
  from: () => ({
    select: () => ({
      in: async (_col: string, wanted: string[]) => ({
        data: suppressed.filter((e) => wanted.includes(e)).map((email) => ({ email })),
        error: null,
      }),
    }),
  }),
}
let authState: "admin" | "member" | "signed-out" = "admin"
vi.mock("@/lib/auth/require-admin", async () => {
  const { NextResponse } = await import("next/server")
  return {
    requireAdmin: vi.fn(async () => {
      if (authState === "signed-out")
        return { ok: false, response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) }
      if (authState === "member")
        return { ok: false, response: NextResponse.json({ error: "Admin access required" }, { status: 403 }) }
      return { ok: true, user: { ...ADMIN }, adminClient: suppressionDb }
    }),
  }
})

const audit: Array<Record<string, unknown>> = []
vi.mock("@/lib/admin-audit", async (orig) => ({
  ...(await orig<typeof import("@/lib/admin-audit")>()),
  logAdminAction: vi.fn(async (entry: Record<string, unknown>) => {
    audit.push(entry)
    return true
  }),
}))

import { POST as testEmail, GET as testEmailInfo } from "@/app/api/admin/test-email/route"
import { GET as preview } from "@/app/api/admin/email-preview/route"
import { deployEnvironment } from "@/lib/deploy-environment"
import { NextRequest } from "next/server"

function post(body: unknown) {
  return testEmail(
    new Request("https://www.tinerary.com/api/admin/test-email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
}

function previewReq(query = "") {
  return preview(new NextRequest(`https://www.tinerary.com/api/admin/email-preview${query}`))
}

const savedEnv = { ...process.env }

beforeEach(() => {
  authState = "admin"
  suppressed = []
  resendSend.mockClear()
  supabaseInsert.mockClear()
  audit.length = 0
  process.env.RESEND_API_KEY = "re_test"
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.com"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service"
  delete process.env.VERCEL_ENV
  delete process.env.USE_RESEND_TEST_DOMAIN
})

afterEach(() => {
  process.env = { ...savedEnv }
})

// ── test-email ────────────────────────────────────────────────────────
describe("test emails go only to the admin who asks", () => {
  it("refuses someone signed out, and a signed-in member who isn't an admin", async () => {
    authState = "signed-out"
    expect((await post({})).status).toBe(401)
    authState = "member"
    expect((await post({ type: "reminder" })).status).toBe(403)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("refuses any address other than the admin's own, and sends nothing", async () => {
    const res = await post({ email: "someone-else@example.com" })
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/your own address/)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("refuses an address list or a cc that sneaks in someone else", async () => {
    expect((await post({ email: ["sid@example.com", "x@example.com"] })).status).toBe(403)
    expect((await post({ to: "x@example.com" })).status).toBe(403)
    expect((await post({ cc: "x@example.com" })).status).toBe(403)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("sends to the admin's own address when none is given, and logs it", async () => {
    const res = await post({})
    expect(res.status).toBe(200)
    expect(resendSend).toHaveBeenCalledTimes(1)
    const msg = resendSend.mock.calls[0][0]
    expect(msg.to).toBe(ADMIN.email)
    expect(msg.cc).toBeUndefined()
    expect(msg.bcc).toBeUndefined()
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorId: ADMIN.id, action: "test_email_sent" })
    // The audit entry names the template, not the address.
    expect(JSON.stringify(audit[0])).not.toMatch(/example\.com/i)
  })

  it("accepts the admin's own address typed in a different case", async () => {
    expect((await post({ email: " sid@example.COM " })).status).toBe(200)
    expect(resendSend.mock.calls[0][0].to).toBe(ADMIN.email)
  })

  it("a suppressed admin address gets nothing (story 50)", async () => {
    suppressed = ["sid@example.com"]
    expect((await post({})).status).toBe(409)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("the test reminder goes to the admin too", async () => {
    expect((await post({ type: "reminder" })).status).toBe(200)
    expect(resendSend.mock.calls[0][0].to).toBe(ADMIN.email)
  })

  it("any template from the preview list can be sent to yourself as a test", async () => {
    expect((await post({ template: "welcome" })).status).toBe(200)
    const msg = resendSend.mock.calls[0][0]
    expect(msg.to).toBe(ADMIN.email)
    expect(String(msg.subject)).toMatch(/^\[test\] /)
    expect(supabaseInsert).not.toHaveBeenCalled()
  })

  it("an unknown template is refused", async () => {
    expect((await post({ template: "nope" })).status).toBe(400)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("the GET help text no longer offers to send anywhere else", async () => {
    const body = await (await testEmailInfo()).json()
    expect(JSON.stringify(body)).not.toMatch(/email\?: string/)
  })
})

// ── environment value ─────────────────────────────────────────────────
describe("the diagnostics block reports the real environment", () => {
  it("reads Vercel's environment first", () => {
    expect(deployEnvironment({ VERCEL_ENV: "production" })).toBe("production")
    expect(deployEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe("preview")
    expect(deployEnvironment({ NODE_ENV: "development" })).toBe("development")
    expect(deployEnvironment({ NODE_ENV: "production" })).toBe("production")
    expect(deployEnvironment({})).not.toBe("unknown")
  })

  it("the live site's test email says production", async () => {
    process.env.VERCEL_ENV = "production"
    await post({})
    const html = String(resendSend.mock.calls[0][0].html)
    expect(html).toMatch(/environment: production/)
    expect(html).not.toMatch(/unknown/i)
  })
})

// ── email-preview ─────────────────────────────────────────────────────
describe("the admin email preview", () => {
  it("stays admin-only", async () => {
    authState = "signed-out"
    expect((await previewReq()).status).toBe(401)
    authState = "member"
    expect((await previewReq("?template=welcome")).status).toBe(403)
  })

  it("lists the templates the app sends, and no billing emails (story 46)", async () => {
    const { templates } = await (await previewReq()).json()
    const ids = templates.map((t: { id: string }) => t.id)
    expect(ids).toEqual(expect.arrayContaining(["welcome", "countdownReminder", "passwordReset", "accountDeletion"]))
    expect(ids.join(" ")).not.toMatch(/planchange|billing|upgrade|downgrade|receipt/i)
    for (const t of templates) expect(t.subject).toBeTruthy()
  })

  it("renders the real send functions' output, sending and logging nothing", async () => {
    const { templates } = await (await previewReq()).json()
    for (const t of templates) {
      const res = await previewReq(`?template=${t.id}`)
      expect(res.status, t.id).toBe(200)
      expect(res.headers.get("content-type")).toMatch(/text\/html/)
      expect((await res.text()).length, t.id).toBeGreaterThan(100)
    }
    expect(resendSend).not.toHaveBeenCalled()
    expect(supabaseInsert).not.toHaveBeenCalled()
  })

  it("the welcome preview is exactly what sendWelcomeEmail sends", async () => {
    const { sendWelcomeEmail, captureEmails } = await import("@/lib/email-notifications")
    const [sent] = await captureEmails(() => sendWelcomeEmail("preview@example.com", "alex"))
    const html = await (await previewReq("?template=welcome")).text()
    expect(html).toBe(sent.html)
  })

  it("keeps no hand-copied template html of its own", () => {
    const src = readFileSync(path.join(process.cwd(), "app/api/admin/email-preview/route.ts"), "utf8")
    expect(src).not.toMatch(/postcardEmail|<div|<html/i)
  })
})

// ── no public route ───────────────────────────────────────────────────
describe("no public route sends a test email", () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f)
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
    })
  }

  it("only admin code mentions the test email route or its templates", () => {
    const offenders = files(path.join(process.cwd(), "app"))
      .filter((f) => !f.includes(`${path.sep}admin${path.sep}`))
      .filter((f) => /test-email|email test successful|test reminder|email-preview/i.test(readFileSync(f, "utf8")))
    expect(offenders).toEqual([])
  })

  it("the test-email route checks for an admin before anything else", () => {
    const src = readFileSync(path.join(process.cwd(), "app/api/admin/test-email/route.ts"), "utf8")
    expect(src).toMatch(/requireAdmin\(\)/)
  })
})
