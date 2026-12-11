/**
 * Story 50: stop emailing addresses that bounce or complain.
 *
 * Resend and Supabase are both faked: nothing here can send a real email.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { readFileSync } from "fs"

// ── fakes ─────────────────────────────────────────────────────────────
const resendSend = vi.fn(async (_p: Record<string, unknown>) => ({ data: { id: "re_1" }, error: null }))
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: (p: Record<string, unknown>) => resendSend(p) }
  },
}))

type Row = Record<string, any>
const db: Record<string, Row[]> = { email_suppressions: [], email_logs: [], profiles: [] }
let failSuppressionRead = false

function from(name: string) {
  const filters: Array<(r: Row) => boolean> = []
  let head = false
  let single = false
  const rows = () => (db[name] ?? []).filter((r) => filters.every((f) => f(r)))
  const result = () => {
    if (name === "email_suppressions" && failSuppressionRead) return { data: null, error: { message: "down" }, count: null }
    const r = rows()
    if (single) return { data: r[0] ?? null, error: null }
    return { data: head ? null : r, error: null, count: r.length }
  }
  const q: any = {
    select: (_c?: string, opts?: { head?: boolean }) => {
      head = !!opts?.head
      return q
    },
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
    not: (c: string) => (filters.push((r) => r[c] != null), q),
    or: () => q,
    order: () => q,
    range: () => q,
    limit: () => q,
    maybeSingle: () => ((single = true), q),
    single: () => ((single = true), q),
    insert: (row: Row) => {
      ;(db[name] ??= []).push({ ...row })
      return Promise.resolve({ error: null })
    },
    upsert: (row: Row) => {
      const list = (db[name] ??= [])
      if (!list.some((r) => r.email === row.email)) list.push({ ...row })
      return Promise.resolve({ error: null })
    },
    update: (patch: Row) => {
      const u: any = {
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), u),
        in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), u),
        then: (res: (v: unknown) => void) => {
          for (const r of rows()) Object.assign(r, patch)
          res({ error: null })
        },
      }
      return u
    },
    then: (res: (v: unknown) => void) => res(result()),
  }
  return q
}

vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ from }) }))
vi.mock("svix", () => ({
  Webhook: class {
    verify(body: string) {
      return JSON.parse(body)
    }
  },
}))

process.env.RESEND_API_KEY = "re_test"
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost"
process.env.SUPABASE_SERVICE_ROLE_KEY = "service"
process.env.RESEND_WEBHOOK_SECRET = "whsec_test"

beforeEach(() => {
  resendSend.mockClear()
  failSuppressionRead = false
  db.email_suppressions = [{ email: "gone@example.com", reason: "hard_bounce" }]
  db.email_logs = []
})

const logFor = (type: string) => db.email_logs.filter((r) => r.email_type === type)

// ── sending ───────────────────────────────────────────────────────────
describe("sending to a suppressed address", () => {
  it("a comment reply email is not sent, and is logged as suppressed, not failed", async () => {
    // Story 44 removed the like email this test used; the reply email takes its place.
    const { sendCommentReplyEmail } = await import("@/lib/activity-emails")
    const r = await sendCommentReplyEmail({ to: "Gone@Example.com ", itineraryId: "t1", commentId: "c1", name: "dani", replierName: "alex", title: "nola", reply: "yes", url: "https://www.tinerary.com/p/nola" })
    expect(resendSend).not.toHaveBeenCalled()
    expect(r.success).toBe(false)
    expect(logFor("comment_reply")).toHaveLength(1)
    expect(logFor("comment_reply")[0].status).toBe("suppressed")
  })

  it("a marketing email is not sent, not even an admin's test", async () => {
    // Story 47: marketing emails live in lib/marketing-emails.ts and are
    // paused; a test to an admin's own address still goes through sendEmail().
    const { sendMarketingEmail } = await import("@/lib/marketing-emails")
    const r = await sendMarketingEmail({
      template: "whats_new",
      userId: "u1",
      test: { email: "gone@example.com", name: "dani" },
    })
    expect(r.success).toBe(false)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("a password reset still goes", async () => {
    const { sendPasswordResetEmail } = await import("@/lib/email-notifications")
    const r = await sendPasswordResetEmail("gone@example.com", "tok")
    expect(r.success).toBe(true)
    expect(resendSend).toHaveBeenCalledTimes(1)
  })

  it("a new sign-in alert still goes", async () => {
    const { sendSignInAlertEmail } = await import("@/lib/email-notifications")
    await sendSignInAlertEmail({ email: "gone@example.com", revokeToken: "t", signInTime: new Date().toISOString() })
    expect(resendSend).toHaveBeenCalledTimes(1)
  })

  it("a sign-in link still goes (it is how a passwordless account gets back in)", async () => {
    const { sendSignInLinkEmail } = await import("@/lib/email-notifications")
    await sendSignInLinkEmail({ email: "gone@example.com", tokenHash: "h", next: "/", reason: "sign-in" })
    expect(resendSend).toHaveBeenCalledTimes(1)
  })

  it("an address that isn't suppressed is sent to", async () => {
    const { sendCommentReplyEmail } = await import("@/lib/activity-emails")
    await sendCommentReplyEmail({ to: "fine@example.com", itineraryId: "t1", commentId: "c1", name: "dani", replierName: "alex", title: "nola", reply: "yes", url: "https://www.tinerary.com/p/nola" })
    expect(resendSend).toHaveBeenCalledTimes(1)
    expect(logFor("comment_reply")[0].status).toBe("sent")
  })

  it("when the list can't be read, nothing that isn't exempt is sent", async () => {
    failSuppressionRead = true
    const { sendPasswordResetEmail } = await import("@/lib/email-notifications")
    const { sendCommentReplyEmail } = await import("@/lib/activity-emails")
    await sendCommentReplyEmail({ to: "fine@example.com", itineraryId: "t1", commentId: "c1", name: "dani", replierName: "alex", title: "nola", reply: "yes", url: "https://www.tinerary.com/p/nola" })
    expect(resendSend).not.toHaveBeenCalled()
    await sendPasswordResetEmail("fine@example.com", "tok")
    expect(resendSend).toHaveBeenCalledTimes(1)
  })

  it("every send in email-notifications goes through the one check", () => {
    const src = readFileSync("lib/email-notifications.ts", "utf8")
    // The only direct call to Resend is inside sendEmail().
    expect(src.match(/\.emails\.send\(/g) ?? []).toHaveLength(1)
    expect(src).toMatch(/async function sendEmail\(/)
  })

  it("the admin test email checks the list too", () => {
    const src = readFileSync("app/api/admin/test-email/route.ts", "utf8")
    expect(src).toMatch(/suppressedAmong/)
  })
})

// ── the webhook ───────────────────────────────────────────────────────
async function hook(type: string, data: Record<string, unknown>) {
  const { POST } = await import("@/app/api/webhooks/resend/route")
  const req = new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    headers: { "svix-id": "1", "svix-timestamp": "1", "svix-signature": "s" },
    body: JSON.stringify({ type, created_at: "", data: { email_id: "re_9", to: ["x"], from: "", subject: "", created_at: "", ...data } }),
  })
  return POST(req)
}

describe("the resend webhook", () => {
  beforeEach(() => {
    db.email_suppressions = []
    db.email_logs = [{ id: "log9", resend_id: "re_9", recipient_email: "Dani@Example.com", status: "sent", email_type: "new_like" }]
  })

  it("a hard bounce suppresses the address", async () => {
    await hook("email.bounced", { bounce: { type: "Permanent", subType: "General", diagnosticCode: ["550 5.1.1 user unknown"] } })
    expect(db.email_suppressions).toEqual([expect.objectContaining({ email: "dani@example.com", reason: "hard_bounce" })])
  })

  it("a domain that doesn't exist counts as hard, even when resend calls it transient", async () => {
    await hook("email.bounced", {
      bounce: { type: "Transient", subType: "General", diagnosticCode: ["smtp; 550 4.4.7 Message expired <421 4.4.0 Unable to lookup DNS for x.invalid>"] },
    })
    expect(db.email_suppressions[0]?.reason).toBe("hard_bounce")
  })

  it("one soft bounce does not suppress; the third does", async () => {
    const soft = { bounce: { type: "Transient", subType: "MailboxFull", diagnosticCode: ["452 mailbox full"] } }
    await hook("email.bounced", soft)
    expect(db.email_suppressions).toHaveLength(0)
    db.email_logs.push(
      { id: "a", resend_id: "re_a", recipient_email: "Dani@Example.com", bounced_at: "2026-12-01" },
      { id: "b", resend_id: "re_b", recipient_email: "Dani@Example.com", bounced_at: "2026-12-02" },
    )
    await hook("email.bounced", soft)
    expect(db.email_suppressions[0]?.reason).toBe("repeated_bounce")
  })

  it("a spam complaint suppresses the address", async () => {
    await hook("email.complained", {})
    expect(db.email_suppressions[0]).toEqual(expect.objectContaining({ email: "dani@example.com", reason: "complaint" }))
  })

  it("an open or a click suppresses nothing", async () => {
    await hook("email.opened", {})
    await hook("email.clicked", {})
    expect(db.email_suppressions).toHaveLength(0)
  })
})

// ── bulk email ────────────────────────────────────────────────────────
describe("bulk email recipients", () => {
  it("leave out addresses on the suppression list, not just ones whose log row still says bounced", () => {
    const src = readFileSync("lib/bulk-email.ts", "utf8")
    expect(src).toMatch(/loadSuppressedSet/)
    expect(src).not.toMatch(/SUPPRESSED_STATUSES/)
  })
})

// ── admin numbers ─────────────────────────────────────────────────────
describe("admin email numbers", () => {
  it("count clicks, and count held-back sends apart from sent", async () => {
    const { emailCounts, emailCountsByType, EMAIL_HELP } = await import("@/lib/admin-metrics")
    const rows = [
      { email_type: "welcome", status: "delivered", delivered_at: "x", opened_at: "x", clicked_at: "x" },
      { email_type: "welcome", status: "delivered", delivered_at: "x", opened_at: "x" },
      { email_type: "welcome", status: "suppressed" },
      { email_type: "new_like", status: "sent" },
    ]
    const c = emailCounts(rows) as any
    expect(c.sent).toBe(3)
    expect(c.opened).toBe(2)
    expect(c.clicked).toBe(1)
    expect(c.suppressed).toBe(1)
    expect(c.noReport).toBe(1)
    const welcome = emailCountsByType(rows).find((t) => t.type === "welcome")!.counts as any
    expect(welcome.clicked).toBe(1)
    expect(welcome.suppressed).toBe(1)
    expect((EMAIL_HELP as any).clicked).toBeTruthy()
    expect((EMAIL_HELP as any).suppressed).toBeTruthy()
  })

  it("the communications page shows clicked and held back per type, and the suppression list", () => {
    const src = readFileSync("app/admin/communications/page.tsx", "utf8")
    expect(src).toMatch(/key: "clicked"/)
    expect(src).toMatch(/key: "suppressed"/)
    expect(src).toMatch(/admin_email_suppressions/)
  })
})
