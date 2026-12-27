/**
 * Story 77: bulk email cannot be sent by accident.
 *
 * Covers the server flow behind /api/admin/bulk-email (preview, test to me,
 * dry run, send) and the step gate the admin page uses to enable "send".
 * Resend, Supabase, the rate limiter and the audit log are all mocked, so
 * nothing here can ever send a real email.
 */
import { LEGAL_VERSION } from "@/lib/legal/meta"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { existsSync } from "fs"
import path from "path"

// ── mocks ─────────────────────────────────────────────────────────────
// lib/marketing-emails is mocked: the pause and the postal address are
// switched per test, and sendMarketingEmail records who it was asked to mail.
const sendMarketingEmail = vi.fn(async (_p: Record<string, any>) => ({ success: true }))
let paused = false
let address: string | null = "po box 1, san antonio, tx"
vi.mock("@/lib/marketing-emails", () => {
  const render = (subject: string) => (i: { name?: string }) => ({
    subject,
    preheader: "",
    html: `<p>hi ${i.name}</p>`,
    text: `hi ${i.name}`,
  })
  return {
    MARKETING_TEMPLATES: {
      one_question: { label: "one question", render: render("one question.") },
      whats_new: { label: "what's new", render: render("what's new") },
      season_planning: { label: "season", render: render("season") },
      event_planning: { label: "events", render: render("events") },
    },
    isMarketingTemplate: (v: unknown) =>
      typeof v === "string" && ["one_question", "whats_new", "season_planning", "event_planning"].includes(v),
    isOneQuestion: (v: unknown) => v === "one_question",
    isMarketingPaused: () => paused,
    MARKETING_PAUSED_MESSAGE: "marketing emails are paused",
    postalAddress: () => address,
    sendMarketingEmail: (p: Record<string, any>) => sendMarketingEmail(p),
  }
})
// Story 104: service notices. The real templates, a recorded sender.
const sendNoticeEmail = vi.fn(async (_p: Record<string, any>) => ({ success: true }))
vi.mock("@/lib/notice-emails", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/notice-emails")>()
  return { ...real, sendNoticeEmail: (p: Record<string, any>) => sendNoticeEmail(p) }
})

vi.mock("@/lib/marketing-unsubscribe", () => ({ unsubscribeUrl: (id: string) => `https://x/unsubscribe?u=${id}` }))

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
  marketing_choice: string
}>
let emailLogs: Array<{ recipient_email: string; status: string }>
let suppressions: Array<{ email: string; reason: string }>
let recentTests: Array<{ actor_id: string; action: string; template: string; created_at: string }>

let authUsers: Record<string, unknown> = {}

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
  createServiceRoleClient: vi.fn(() => ({
    from: (n: string) => table(n, true),
    // migration 141's list; its own rules are tested in db/marketing-choice-db
    rpc: (_n: string, args: { p_choice: string }) => ({
      range: async () => ({ data: people.filter((p) => p.email && p.marketing_choice === args.p_choice), error: null }),
    }),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: authUsers[id] ?? null }, error: null }) } },
  })),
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

const totalSends = () => sendMarketingEmail.mock.calls.length

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  sendMarketingEmail.mockClear()
  sendNoticeEmail.mockClear()
  paused = false
  address = "po box 1, san antonio, tx"
  audit.length = 0
  auditWorks = true
  isAdmin = true
  people = [
    { id: "u1", email: "ana@example.com", name: "ana", username: "ana", marketing_choice: "yes" },
    { id: "u2", email: "ben@example.com", name: "ben", username: "ben", marketing_choice: "yes" },
    {
      id: "u3",
      email: "BOUNCE@example.com",
      name: "cat",
      username: "cat",
      marketing_choice: "yes",
    },
    { id: "u4", email: "dan@example.com", name: "dan", username: "dan", marketing_choice: "not asked" },
    { id: "u5", email: null, name: "eve", username: "eve", marketing_choice: "yes" },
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

describe("the one question (story 115)", () => {
  it("lists only people never asked, not anyone who answered", async () => {
    people.push({ id: "u6", email: "fay@example.com", name: "fay", username: "fay", marketing_choice: "no" })
    const data = await (await post({ action: "dry_run", template: "one_question" })).json()
    expect(data.recipients.map((r: { id: string }) => r.id)).toEqual(["u4"])
    expect(totalSends()).toBe(0)
  })

  it("is not held by the marketing pause, but still needs a postal address", async () => {
    paused = true
    expect((await (await post({ action: "preview", template: "one_question" })).json()).blockers).toEqual([])
    address = null
    const res = await post({ action: "send", template: "one_question", confirmCount: "1" })
    expect(res.status).toBe(423)
    expect(totalSends()).toBe(0)
  })
})

describe("test to me", () => {
  it("sends one email, to the admin only, and audits it", async () => {
    const res = await post({ action: "test", template: "season_planning" })
    expect(res.status).toBe(200)
    expect(totalSends()).toBe(1)
    expect(sendMarketingEmail).toHaveBeenCalledWith({
      template: "season_planning",
      userId: ADMIN.id,
      test: { email: ADMIN.email, name: expect.anything() },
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
    expect(sendMarketingEmail.mock.calls.map((c: any) => c[0].userId).sort()).toEqual(["u1", "u2"])
    const row = audit.find((a) => a.action === "bulk_email_send")
    expect(row).toMatchObject({ actor_id: ADMIN.id })
    expect(row!.metadata).toMatchObject({ template: "whats_new", subject: "what's new", count: 2 })
  })
})

describe("story 47: the pause and the postal address", () => {
  const passedTest = () =>
    recentTests.push({
      actor_id: ADMIN.id,
      action: "bulk_email_test",
      template: "whats_new",
      created_at: new Date().toISOString(),
    })

  it("a real send is refused while marketing emails are paused", async () => {
    paused = true
    passedTest()
    const res = await post({ action: "send", template: "whats_new", confirmCount: "2" })
    const data = await res.json()
    expect(res.status).toBe(423)
    expect(data.error).toMatch(/paused/)
    expect(totalSends()).toBe(0)
    expect(audit.find((a) => a.action === "bulk_email_send")).toBeFalsy()
  })

  it("a real send is refused with no postal address, and says so", async () => {
    address = null
    passedTest()
    const res = await post({ action: "send", template: "whats_new", confirmCount: "2" })
    const data = await res.json()
    expect(res.status).toBe(423)
    expect(data.error).toMatch(/postal address/)
    expect(totalSends()).toBe(0)
  })

  it("preview, dry run and a test to yourself still work while paused, and list what blocks a send", async () => {
    paused = true
    address = null
    const preview = await (await post({ action: "preview", template: "whats_new" })).json()
    expect(preview.success).toBe(true)
    expect(preview.blockers).toHaveLength(2)
    const dry = await (await post({ action: "dry_run", template: "whats_new" })).json()
    expect(dry.count).toBe(2)
    expect(dry.blockers).toHaveLength(2)
    const test = await post({ action: "test", template: "whats_new" })
    expect(test.status).toBe(200)
    expect(totalSends()).toBe(1)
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
    ["paused or no postal address (story 47)", { blocked: true }],
  ])("is disabled when %s", (_label, patch) => {
    expect(bulkSendReady({ ...done, ...patch })).toBe(false)
  })
})

describe("story 104: the terms and privacy notice goes to every account", () => {
  const passedNoticeTest = () =>
    recentTests.push({
      actor_id: ADMIN.id,
      action: "bulk_email_test",
      template: "terms_update",
      created_at: new Date().toISOString(),
    })

  it("reaches every account with an email, marketing on or off, minus suppressed", async () => {
    const data = await (await post({ action: "dry_run", template: "terms_update" })).json()
    expect(data.count).toBe(3)
    expect(data.recipients.map((r: { id: string }) => r.id).sort()).toEqual(["u1", "u2", "u4"])
    expect(data.audience).toBe("every_account")
    expect(data.suppressed).toBe(1)
    expect(totalSends() + sendNoticeEmail.mock.calls.length).toBe(0)
  })

  it("skips people who already agreed to these terms, and our test accounts", async () => {
    const row = (id: string, email: string, tos_version: string | null) => ({ ...people[0], id, email, tos_version })
    people = [
      ...people,
      row("old", "old@gmail.com", "1.0.0"),
      row("new", "new@gmail.com", LEGAL_VERSION),
      row("qa1", "qa-test-kenji@example.com", "1.0.0"),
      row("qa2", "qa-test-b@tinerary.invalid", null),
    ]
    const data = await (await post({ action: "dry_run", template: "terms_update" })).json()
    expect(data.recipients.map((r: { id: string }) => r.id).sort()).toEqual(["old", "u1", "u2", "u4"])
  })

  it("tells real people who joined at 13 and over, but not that version's fake sign-ups", async () => {
    const row = (id: string, tos_version: string) => ({ ...people[0], id, email: `${id}@gmail.com`, tos_version })
    people = [row("real", "2.0.0"), row("fake", "2.0.0"), row("typed", "2.0.0"), row("fake21", "2.1.0"), row("joined18", LEGAL_VERSION)]
    authUsers = {
      real: { email_confirmed_at: "2026-12-21", app_metadata: {} },
      fake: { email_confirmed_at: null, app_metadata: {} },
      // Typed into the save box and never confirmed from the inbox.
      typed: { email_confirmed_at: "2026-12-21", app_metadata: { email_unverified: true } },
    }
    const data = await (await post({ action: "dry_run", template: "terms_update" })).json()
    expect(data.recipients.map((r: { id: string }) => r.id)).toEqual(["real"])
  })

  it("isn't held back by the marketing pause or a missing postal address", async () => {
    paused = true
    address = null
    passedNoticeTest()
    const preview = await (await post({ action: "preview", template: "terms_update" })).json()
    expect(preview.blockers).toEqual([])
    expect(preview.subject).toBe("we rewrote our terms and privacy page")
    const res = await post({ action: "send", template: "terms_update", confirmCount: "3" })
    expect(res.status).toBe(200)
    expect(sendNoticeEmail.mock.calls.map((c: any) => c[0].userId).sort()).toEqual(["u1", "u2", "u4"])
    expect(totalSends()).toBe(0)
  })

  it("still needs a test to yourself first and the count typed back", async () => {
    expect((await post({ action: "send", template: "terms_update", confirmCount: "3" })).status).toBe(412)
    passedNoticeTest()
    expect((await post({ action: "send", template: "terms_update", confirmCount: "2" })).status).toBe(409)
    expect(sendNoticeEmail).not.toHaveBeenCalled()
  })

  it("a test goes to the admin only, through the notice sender", async () => {
    const res = await post({ action: "test", template: "terms_update" })
    expect(res.status).toBe(200)
    expect(sendNoticeEmail).toHaveBeenCalledWith({
      template: "terms_update",
      userId: ADMIN.id,
      test: { email: ADMIN.email, name: expect.anything() },
    })
  })
})
