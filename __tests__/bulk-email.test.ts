/**
 * Story 77: bulk email cannot be sent by accident.
 *
 * Covers the server flow behind /api/admin/bulk-email (preview, test to me,
 * dry run, send) and the step gate the admin page uses to enable "send".
 * Resend, Supabase, the rate limiter and the audit log are all mocked, so
 * nothing here can ever send a real email.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { existsSync } from "fs"
import path from "path"

// ── mocks ─────────────────────────────────────────────────────────────
const sendWhatsNewEmail = vi.fn(async () => ({ success: true }))
const sendSummerPlanningEmail = vi.fn(async () => ({ success: true }))
const sendEventPlanningEmail = vi.fn(async () => ({ success: true }))

vi.mock("@/lib/email-notifications", () => ({
  sendWhatsNewEmail: (...a: unknown[]) => sendWhatsNewEmail(...(a as [])),
  sendSummerPlanningEmail: (...a: unknown[]) => sendSummerPlanningEmail(...(a as [])),
  sendEventPlanningEmail: (...a: unknown[]) => sendEventPlanningEmail(...(a as [])),
  renderWhatsNewEmail: (name?: string) => ({ subject: "what's new", html: `<p>hi ${name}</p>` }),
  renderSummerPlanningEmail: (name?: string) => ({ subject: "summer", html: `<p>hi ${name}</p>` }),
  renderEventPlanningEmail: (name?: string) => ({ subject: "events", html: `<p>hi ${name}</p>` }),
}))

const audit: Array<Record<string, unknown>> = []
let auditWorks = true
vi.mock("@/lib/audit-log", () => ({
  writeAuditLog: vi.fn(async (e: Record<string, unknown>) => {
    if (auditWorks) audit.push(e)
  }),
  recordAuditLog: vi.fn(async (e: Record<string, unknown>) => {
    if (!auditWorks) return false
    audit.push(e)
    return true
  }),
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ allowed: true, remaining: 1, resetAt: Date.now() })),
  getClientIp: () => "1.2.3.4",
}))

// A fake database: profiles, email_logs, admin_audit_logs. The session client
// sees only the admin's own profile; the service-role client sees everyone.
const ADMIN = { id: "admin-1", email: "sid@example.com" }
let isAdmin = true
let people: Array<{
  id: string
  email: string | null
  name: string | null
  username: string | null
  marketing_consent: boolean
}>
let emailLogs: Array<{ recipient_email: string; status: string }>
let suppressions: Array<{ email: string; reason: string }>
let recentTests: Array<{ actor_id: string; action: string; template: string; created_at: string }>

function table(name: string, service = false) {
  const filters: Array<(r: any) => boolean> = []
  const q: any = {
    select: () => q,
    eq: (col: string, val: unknown) => {
      if (col === "metadata->>template") filters.push((r) => r.template === val)
      else filters.push((r) => r[col] === val)
      return q
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]))
      return q
    },
    not: (col: string) => {
      filters.push((r) => r[col] != null)
      return q
    },
    gte: (col: string, val: string) => {
      filters.push((r) => r[col] >= val)
      return q
    },
    order: () => q,
    limit: () => q,
    range: () => q,
    single: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve({ data: rows(), error: null }).then(res),
  }
  function rows() {
    let src: any[] = []
    if (name === "profiles") src = service ? people : [{ id: ADMIN.id, is_admin: isAdmin }]
    if (name === "admin_profiles") src = people.map((p) => ({ ...p, email: p.email && "x•••@masked" }))
    if (name === "email_logs") src = emailLogs
    // story 50: the suppression list is its own table
    if (name === "email_suppressions") src = suppressions
    if (name === "admin_audit_logs") src = recentTests
    return src.filter((r) => filters.every((f) => f(r)))
  }
  return q
}

vi.mock("@/utils/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: ADMIN } }) },
    from: (n: string) => table(n),
  })),
  createServiceRoleClient: vi.fn(() => ({ from: (n: string) => table(n, true) })),
}))

import { POST } from "@/app/api/admin/bulk-email/route"
import { bulkSendReady, confirmationMatches, filterRecipients } from "@/lib/bulk-email"

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/admin/bulk-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
}

const totalSends = () =>
  sendWhatsNewEmail.mock.calls.length +
  sendSummerPlanningEmail.mock.calls.length +
  sendEventPlanningEmail.mock.calls.length

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  sendWhatsNewEmail.mockClear()
  sendSummerPlanningEmail.mockClear()
  sendEventPlanningEmail.mockClear()
  audit.length = 0
  auditWorks = true
  isAdmin = true
  people = [
    { id: "u1", email: "ana@example.com", name: "ana", username: "ana", marketing_consent: true },
    { id: "u2", email: "ben@example.com", name: "ben", username: "ben", marketing_consent: true },
    {
      id: "u3",
      email: "BOUNCE@example.com",
      name: "cat",
      username: "cat",
      marketing_consent: true,
    },
    { id: "u4", email: "dan@example.com", name: "dan", username: "dan", marketing_consent: false },
    { id: "u5", email: null, name: "eve", username: "eve", marketing_consent: true },
  ]
  emailLogs = [
    // story 50: a later "delivered" report used to hide a bounce; the list doesn't care
    { recipient_email: "bounce@example.com", status: "delivered" },
    { recipient_email: "ana@example.com", status: "delivered" },
  ]
  suppressions = [{ email: "bounce@example.com", reason: "hard_bounce" }]
  recentTests = []
})

describe("recipients", () => {
  it("are only users with marketing emails on, minus suppressed addresses", async () => {
    const res = await post({ action: "dry_run", template: "whats_new" })
    const data = await res.json()
    expect(res.status).toBe(200)
    expect(data.count).toBe(2)
    expect(data.recipients.map((r: { id: string }) => r.id).sort()).toEqual(["u1", "u2"])
    // story 81: the dry run names who, with addresses masked
    expect(data.recipients.map((r: { email: string }) => r.email).sort()).toEqual([
      "a•••@example.com",
      "b•••@example.com",
    ])
    expect(data.suppressed).toBe(1)
  })

  it("filterRecipients drops suppressed addresses case-insensitively and duplicates", () => {
    const out = filterRecipients(
      [
        { id: "1", email: "A@x.com", name: "a", username: null },
        { id: "2", email: "a@x.com", name: "a2", username: null },
        { id: "3", email: "b@x.com", name: null, username: "b" },
      ],
      new Set(["b@x.com"]),
    )
    expect(out).toEqual([{ id: "1", email: "A@x.com", name: "a" }])
  })
})

describe("dry run", () => {
  it("sends nothing and is written to the audit log", async () => {
    await post({ action: "dry_run", template: "whats_new" })
    expect(totalSends()).toBe(0)
    const row = audit.find((a) => a.action === "bulk_email_dry_run")
    expect(row).toBeTruthy()
    expect(row!.actor_id).toBe(ADMIN.id)
    expect(row!.metadata).toMatchObject({ template: "whats_new", subject: "what's new", count: 2 })
  })
})

describe("test to me", () => {
  it("sends one email, to the admin only, and audits it", async () => {
    const res = await post({ action: "test", template: "summer_planning" })
    expect(res.status).toBe(200)
    expect(totalSends()).toBe(1)
    expect(sendSummerPlanningEmail).toHaveBeenCalledWith({
      email: ADMIN.email,
      name: expect.anything(),
    })
    expect(audit.find((a) => a.action === "bulk_email_test")).toBeTruthy()
  })
})

describe("send", () => {
  const passedTest = () =>
    recentTests.push({
      actor_id: ADMIN.id,
      action: "bulk_email_test",
      template: "whats_new",
      created_at: new Date().toISOString(),
    })

  it("is refused without a typed confirmation", async () => {
    passedTest()
    const res = await post({ action: "send", template: "whats_new" })
    expect(res.status).toBe(400)
    expect(totalSends()).toBe(0)
  })

  it("is refused when the typed number is not the real recipient count", async () => {
    passedTest()
    const res = await post({ action: "send", template: "whats_new", confirmCount: "5" })
    const data = await res.json()
    expect(res.status).toBe(409)
    expect(data.count).toBe(2)
    expect(totalSends()).toBe(0)
  })

  it("is refused until a test has gone to the admin first", async () => {
    const res = await post({ action: "send", template: "whats_new", confirmCount: "2" })
    expect(res.status).toBe(412)
    expect(totalSends()).toBe(0)
  })

  it("is refused if the audit log cannot be written", async () => {
    passedTest()
    auditWorks = false
    const res = await post({ action: "send", template: "whats_new", confirmCount: "2" })
    expect(res.status).toBe(503)
    expect(totalSends()).toBe(0)
  })

  it("is refused for non-marketing templates", async () => {
    const res = await post({ action: "send", template: "signin_alert", confirmCount: "2" })
    expect(res.status).toBe(400)
    expect(totalSends()).toBe(0)
  })

  it("is refused for non-admins", async () => {
    isAdmin = false
    passedTest()
    const res = await post({ action: "send", template: "whats_new", confirmCount: "2" })
    expect(res.status).toBe(403)
    expect(totalSends()).toBe(0)
  })

  it("sends to exactly the confirmed recipients and audits who, subject and count", async () => {
    passedTest()
    const res = await post({ action: "send", template: "whats_new", confirmCount: " 2 " })
    expect(res.status).toBe(200)
    expect(sendWhatsNewEmail.mock.calls.map((c: any) => c[0].email).sort()).toEqual([
      "ana@example.com",
      "ben@example.com",
    ])
    const row = audit.find((a) => a.action === "bulk_email_send")
    expect(row).toMatchObject({ actor_id: ADMIN.id })
    expect(row!.metadata).toMatchObject({ template: "whats_new", subject: "what's new", count: 2 })
  })
})

describe("the old one-click paths are gone", () => {
  it("send-email no longer accepts sendToAll", async () => {
    const { POST: sendEmail } = await import("@/app/api/admin/send-email/route")
    const res = await sendEmail(
      new Request("http://localhost/api/admin/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailType: "whats_new", sendToAll: true }),
      }),
    )
    expect(res.status).toBe(400)
    expect(totalSends()).toBe(0)
  })

  it("the unguarded bulk routes are removed", () => {
    const root = path.resolve(__dirname, "..")
    expect(existsSync(path.join(root, "app/api/admin/send-bulk-email/route.ts"))).toBe(false)
    expect(existsSync(path.join(root, "app/api/admin/send-bulk-welcome/route.ts"))).toBe(false)
  })
})

describe("confirmationMatches", () => {
  it("needs the exact count typed, and never matches zero recipients", () => {
    expect(confirmationMatches("2", 2)).toBe(true)
    expect(confirmationMatches(" 2 ", 2)).toBe(true)
    expect(confirmationMatches("02", 2)).toBe(false)
    expect(confirmationMatches("3", 2)).toBe(false)
    expect(confirmationMatches("", 2)).toBe(false)
    expect(confirmationMatches(2, 2)).toBe(false)
    expect(confirmationMatches("0", 0)).toBe(false)
  })
})

describe("send button gate", () => {
  const done = { previewed: true, testSent: true, dryRunCount: 12, typed: "12", sending: false }
  it("is enabled only when every step is complete", () => {
    expect(bulkSendReady(done)).toBe(true)
  })
  it.each([
    ["not previewed", { previewed: false }],
    ["no test sent", { testSent: false }],
    ["no dry run", { dryRunCount: null }],
    ["nobody to send to", { dryRunCount: 0, typed: "0" }],
    ["wrong number typed", { typed: "11" }],
    ["already sending", { sending: true }],
  ])("is disabled when %s", (_label, patch) => {
    expect(bulkSendReady({ ...done, ...patch })).toBe(false)
  })
})
