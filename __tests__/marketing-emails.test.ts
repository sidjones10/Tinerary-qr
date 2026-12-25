/**
 * Story 47: marketing emails are paused and made compliant.
 *
 * Resend and Supabase are mocked. Nothing here can send a real email.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { existsSync } from "fs"
import path from "path"

// ── mocks ─────────────────────────────────────────────────────────────
const resendSend = vi.fn(async (_msg: Record<string, unknown>) => ({ data: { id: "re_1" } }))
const sendEmailTypes: string[] = []
const logEmail = vi.fn(async (_e: Record<string, unknown>) => {})
vi.mock("@/lib/email-notifications", () => ({
  APP_URL: "https://www.tinerary.com",
  FROM_EMAIL: "Tinerary <noreply@tinerary.com>",
  // story 50's wrapper: the suppression check happens in there too
  sendEmail: (type: string, msg: Record<string, unknown>) => {
    sendEmailTypes.push(type)
    return resendSend(msg)
  },
  logEmail: (e: Record<string, unknown>) => logEmail(e),
}))

// story 50's suppression list
let suppressed = new Set<string>()
vi.mock("@/lib/email-suppression", () => ({
  suppressedAmong: async (_db: unknown, emails: string[]) =>
    new Set(emails.map((e) => e.toLowerCase()).filter((e) => suppressed.has(e))),
}))

let people: Array<{ id: string; email: string | null; name: string | null; marketing_choice: string; marketing_asked_at?: string | null }>
let emailLogs: Array<{ recipient_email: string; status: string }>
const updates: Array<{ table: string; values: Record<string, unknown>; id: unknown }> = []
const inserts: Array<{ table: string; rows: unknown }> = []

function table(name: string) {
  const filters: Array<(r: any) => boolean> = []
  let pendingUpdate: Record<string, unknown> | null = null
  const q: any = {
    select: () => q,
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val)
      return q
    },
    ilike: (col: string, val: string) => {
      filters.push((r) => String(r[col]).toLowerCase() === val.toLowerCase())
      return q
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]))
      return q
    },
    is: (col: string) => {
      filters.push((r) => r[col] == null)
      return q
    },
    limit: () => q,
    update: (values: Record<string, unknown>) => {
      pendingUpdate = values
      return q
    },
    insert: async (rows: unknown) => {
      inserts.push({ table: name, rows })
      return { error: null }
    },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) => {
      const found = rows()
      if (pendingUpdate) for (const r of found) {
        updates.push({ table: name, values: pendingUpdate, id: r.id })
        Object.assign(r, pendingUpdate)
      }
      return Promise.resolve({ data: found, error: null }).then(res)
    },
  }
  function rows() {
    const src: any[] = name === "profiles" ? people : name === "email_logs" ? emailLogs : []
    return src.filter((r) => filters.every((f) => f(r)))
  }
  return q
}
const db = {
  from: (n: string) => table(n),
  // migration 141: the answer and its record, saved together
  rpc: async (_n: string, a: { p_user_id: string; p_choice: string; p_version: string }) => {
    const p = people.find((x) => x.id === a.p_user_id)
    if (!p) return { data: false, error: null }
    p.marketing_choice = a.p_choice
    inserts.push({ table: "consent_records", rows: a })
    return { data: true, error: null }
  },
}
vi.mock("@/utils/supabase/server", () => ({
  createServiceRoleClient: vi.fn(() => db),
}))

import {
  MARKETING_TEMPLATES,
  isMarketingPaused,
  sendMarketingEmail,
  seasonFor,
} from "@/lib/marketing-emails"
import {
  unsubscribeToken,
  verifyUnsubscribeToken,
  unsubscribeUrl,
  oneClickUnsubscribeUrl,
} from "@/lib/marketing-unsubscribe"

const ADDRESS = "po box 123, san antonio, tx 78201"

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key"
  process.env.MARKETING_POSTAL_ADDRESS = ADDRESS
  resendSend.mockClear()
  logEmail.mockClear()
  updates.length = 0
  inserts.length = 0
  people = [
    { id: "u1", email: "ana@example.com", name: "ana", marketing_choice: "yes" },
    { id: "u2", email: "ben@example.com", name: "ben", marketing_choice: "no" },
    { id: "u3", email: "cam@example.com", name: "cam", marketing_choice: "yes" },
  ]
  emailLogs = []
  suppressed = new Set(["cam@example.com"])
  sendEmailTypes.length = 0
})

afterEach(() => {
  delete process.env.MARKETING_POSTAL_ADDRESS
})

// ── the pause ─────────────────────────────────────────────────────────
describe("the pause", () => {
  it("is on until sid approves new copy", () => {
    expect(isMarketingPaused()).toBe(true)
  })

  it("stops every real marketing send, even to someone with marketing on", async () => {
    for (const template of Object.keys(MARKETING_TEMPLATES).filter((t) => t !== "one_question")) {
      const res = await sendMarketingEmail({ template: template as any, userId: "u1" })
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/paused/)
    }
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("still lets an admin send a test to their own address", async () => {
    const res = await sendMarketingEmail({
      template: "whats_new",
      userId: "admin-1",
      test: { email: "sid@example.com", name: "sid" },
    })
    expect(res.success).toBe(true)
    expect(resendSend).toHaveBeenCalledTimes(1)
    expect(resendSend.mock.calls[0][0].to).toBe("sid@example.com")
  })
})

// ── once the pause lifts ──────────────────────────────────────────────
describe("a real send (pause lifted)", () => {
  const send = (userId: string) =>
    sendMarketingEmail({ template: "whats_new", userId, paused: false })

  it("goes only to people with marketing emails on", async () => {
    const res = await send("u2")
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/marketing emails off/)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("never goes to an address on the suppression list", async () => {
    const res = await send("u3")
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/bounced or complained/)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("is refused without a postal address", async () => {
    delete process.env.MARKETING_POSTAL_ADDRESS
    const res = await send("u1")
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/postal address/)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("carries one-click unsubscribe, the List-Unsubscribe header, the address and a text version", async () => {
    const res = await send("u1")
    expect(res.success).toBe(true)
    const msg = resendSend.mock.calls[0][0] as any
    expect(msg.to).toBe("ana@example.com")
    const oneClick = oneClickUnsubscribeUrl("u1")
    expect(msg.headers["List-Unsubscribe"]).toBe(`<${oneClick}>`)
    expect(msg.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
    const link = unsubscribeUrl("u1").replace(/&/g, "&amp;")
    expect(msg.html).toContain(link)
    expect(msg.html).toContain("unsubscribe")
    expect(msg.html).toContain(ADDRESS)
    expect(typeof msg.text).toBe("string")
    expect(msg.text).toContain(unsubscribeUrl("u1"))
    expect(msg.text).toContain(ADDRESS)
    expect(sendEmailTypes).toEqual(["whats_new"])
    // story 41's one layout
    expect(msg.html).toContain("data-email-layout")
    expect(msg.html).toMatch(/data-preheader[^>]*>[^<\s][^<]*</)
    expect(logEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "whats_new", status: "sent", userId: "u1" }),
    )
  })
})

// ── the copy ──────────────────────────────────────────────────────────
describe("the templates", () => {
  const BANNED = [
    /interactive map/i,
    /real[- ]time/i,
    /3x/i,
    /new features this month/i,
    /5 days, 2 days/i,
    /summer 2026/i,
    /20\d\d/, // no hardcoded year
    /<img/i, // no stock photos, no broken hero
    /\.jpg/i,
    /itinerary/i,
    /!/, // no exclamation marks in copy
    /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, // no emoji
    /&#9992;|&#127757;|&#127881;/, // airplane, globe, party as entities
  ]

  for (const [key, t] of Object.entries(MARKETING_TEMPLATES)) {
    it(`${key} makes no claims we can't back up, and has no photos or emoji`, () => {
      const { subject, html, text, preheader } = t.render({
        name: "alex",
        unsubscribeUrl: "https://www.tinerary.com/unsubscribe?u=x&t=y",
        postalAddress: ADDRESS,
        now: new Date("2026-06-15T12:00:00Z"),
      })
      // strip the html shell before looking for "!" (doctype)
      const visible = html
        .replace(/<!DOCTYPE[^>]*>/i, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
      for (const bad of BANNED) {
        expect(subject, `subject: ${bad}`).not.toMatch(bad)
        expect(preheader, `preheader: ${bad}`).not.toMatch(bad)
        expect(visible, `html: ${bad}`).not.toMatch(bad)
        expect(text, `text: ${bad}`).not.toMatch(bad)
      }
      expect(subject).toBe(subject.toLowerCase())
      expect(html).toContain(key === "one_question" ? "no thanks" : "/start")
    })
  }

  it("works out the season from the send date instead of hardcoding it", () => {
    expect(seasonFor(new Date("2026-01-10T12:00:00Z"))).toBe("winter")
    expect(seasonFor(new Date("2026-04-10T12:00:00Z"))).toBe("spring")
    expect(seasonFor(new Date("2026-07-10T12:00:00Z"))).toBe("summer")
    expect(seasonFor(new Date("2026-10-10T12:00:00Z"))).toBe("fall")
    const fall = MARKETING_TEMPLATES.season_planning.render({
      name: "alex",
      unsubscribeUrl: "u",
      postalAddress: ADDRESS,
      now: new Date("2026-10-10T12:00:00Z"),
    })
    expect(fall.subject).toContain("fall")
    expect(fall.subject).not.toContain("summer")
  })

  it("the older pink what's new script is gone, leaving one what's new", () => {
    const root = path.resolve(__dirname, "..")
    expect(existsSync(path.join(root, "scripts/send-bulk-email.js"))).toBe(false)
    expect(Object.keys(MARKETING_TEMPLATES).filter((k) => k.includes("whats_new"))).toEqual([
      "whats_new",
    ])
  })
})

// ── the one question (story 115) ─────────────────────────────────────
describe("the one question", () => {
  const ask = (userId: string) => sendMarketingEmail({ template: "one_question", userId, db })

  it("goes once to someone never asked, with a yes, a no and an unsubscribe link", async () => {
    people.push({ id: "u4", email: "dot@example.com", name: "dot", marketing_choice: "not asked" })
    expect((await ask("u4")).success).toBe(true)
    const mail = resendSend.mock.calls[0][0] as { subject: string; html: string; text: string }
    expect(mail.subject).toBe("one question.")
    expect(mail.html).toContain("we're about to start sending plans, trips and the odd birthday reminder.".replace("'", "&#39;"))
    for (const part of ["answer=yes", "answer=no", "/unsubscribe?u=u4"]) {
      expect(mail.html).toContain(part)
      expect(mail.text).toContain(part)
    }
    expect(mail.text).toContain(ADDRESS)

    expect((await ask("u4")).error).toMatch(/already asked/)
    expect(resendSend).toHaveBeenCalledTimes(1)
  })

  it("never goes to anyone who said yes or no, or to a suppressed address", async () => {
    people.push({ id: "u5", email: "cam@example.com", name: "c", marketing_choice: "not asked" })
    for (const id of ["u1", "u2", "u5"]) expect((await ask(id)).success).toBe(false)
    expect(resendSend).not.toHaveBeenCalled()
  })

  it("does not send without a postal address", async () => {
    people.push({ id: "u4", email: "dot@example.com", name: "dot", marketing_choice: "not asked" })
    delete process.env.MARKETING_POSTAL_ADDRESS
    expect((await ask("u4")).error).toMatch(/postal address/)
    expect(people.find((p) => p.id === "u4")!.marketing_asked_at).toBeUndefined()
  })

  it("an answer link works for its owner only, and an unsubscribe link can't say yes", async () => {
    const { answerUrl, verifyAnswerToken } = await import("@/lib/marketing-unsubscribe")
    const token = new URL(answerUrl("u1", "yes")).searchParams.get("t")
    expect(verifyAnswerToken("u1", token)).toBe(true)
    expect(verifyAnswerToken("u2", token)).toBe(false)
    expect(verifyAnswerToken("u1", unsubscribeToken("u1"))).toBe(false)
  })
})

// ── unsubscribe ───────────────────────────────────────────────────────
describe("unsubscribe", () => {
  it("tokens are tied to one person", () => {
    const t = unsubscribeToken("u1")
    expect(verifyUnsubscribeToken("u1", t)).toBe(true)
    expect(verifyUnsubscribeToken("u2", t)).toBe(false)
    expect(verifyUnsubscribeToken("u1", "nope")).toBe(false)
    expect(verifyUnsubscribeToken("u1", null)).toBe(false)
  })

  it("one-click POST turns marketing emails off and records it", async () => {
    const { POST } = await import("@/app/api/unsubscribe/route")
    const res = await POST(
      new Request(oneClickUnsubscribeUrl("u1"), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }),
    )
    expect(res.status).toBe(200)
    expect(people.find((p) => p.id === "u1")!.marketing_choice).toBe("no")
    expect(inserts.find((i) => i.table === "consent_records")).toBeTruthy()
  })

  it("refuses a forged link and changes nothing", async () => {
    const { POST } = await import("@/app/api/unsubscribe/route")
    const res = await POST(
      new Request("https://www.tinerary.com/api/unsubscribe?u=u1&t=forged", { method: "POST" }),
    )
    expect(res.status).toBe(400)
    expect(people.find((p) => p.id === "u1")!.marketing_choice).toBe("yes")
  })

  it("is reachable without signing in", async () => {
    const { PROTECTED_ROUTES } = await import("@/lib/proxy-routes")
    expect(PROTECTED_ROUTES.some((r: string) => "/unsubscribe".startsWith(r))).toBe(false)
  })
})

// Runs last: it swaps module mocks.
describe("side doors", () => {
  it("the single-person admin send refuses marketing emails", async () => {
    vi.doMock("@/lib/rate-limit", () => ({
      rateLimit: async () => ({ allowed: true, remaining: 1, resetAt: Date.now() }),
      getClientIp: () => "1.2.3.4",
    }))
    vi.doMock("@/lib/audit-log", () => ({ writeAuditLog: async () => {} }))
    vi.doMock("@/utils/supabase/server", () => ({
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
        from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { is_admin: true } }) }) }) }),
      }),
      createServiceRoleClient: () => db,
    }))
    vi.resetModules()
    const { POST } = await import("@/app/api/admin/send-email/route")
    for (const emailType of ["whats_new", "event_planning", "season_planning", "summer_planning"]) {
      const res = await POST(
        new Request("http://localhost/api/admin/send-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emailType, recipientIds: ["u1"] }),
        }),
      )
      expect(res.status).toBe(400)
    }
    expect(resendSend).not.toHaveBeenCalled()
    vi.doUnmock("@/utils/supabase/server")
    vi.resetModules()
  })

  it("search no longer queues location marketing emails", async () => {
    const { readFileSync } = await import("fs")
    const src = readFileSync(path.resolve(__dirname, "../lib/search-service.ts"), "utf8")
    expect(src).not.toContain("queue_location_marketing_email")
  })
})
