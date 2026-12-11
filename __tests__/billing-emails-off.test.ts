import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Story 46: paid plans do not exist, so the "downgrade scheduled" and
// "you've been upgraded!" emails must never send. The templates stay in the
// code for when billing is real.

const send = vi.fn(async () => ({ data: { id: "should-not-happen" }, error: null }))
const insert = vi.fn(async () => ({ error: null }))

vi.mock("resend", () => ({
  Resend: class {
    emails = { send }
  },
}))
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: () => ({ insert }) }),
}))

beforeEach(() => {
  send.mockClear()
  insert.mockClear()
  process.env.RESEND_API_KEY = "re_test"
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service"
})

describe("billing emails cannot send", () => {
  it("billing emails are switched off", async () => {
    const { BILLING_EMAILS_ENABLED } = await import("@/lib/billing-emails")
    expect(BILLING_EMAILS_ENABLED).toBe(false)
  })

  it.each(["upgrade", "downgrade"] as const)("the %s email reaches no one", async (changeType) => {
    const { sendPlanChangeReceiptEmail } = await import("@/lib/email-notifications")
    const result = await sendPlanChangeReceiptEmail("owner@example.com", changeType, "premium", "basic", 100, "2027-01-01")
    expect(send).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    expect(result.success).toBe(false)
  })

  it("the plan-change server action stops before loading the email code", () => {
    const action = readFileSync("app/actions/business-actions.ts", "utf8")
    const body = action.slice(action.indexOf("export async function sendPlanChangeEmail"))
    const guard = body.indexOf("if (!BILLING_EMAILS_ENABLED)")
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(body.indexOf("sendPlanChangeReceiptEmail"))
  })

  it("no admin preview or send tool offers a billing email", () => {
    for (const file of [
      "app/api/admin/email-preview/route.ts",
      "app/admin/email-preview/page.tsx",
      "app/api/admin/send-email/route.ts",
      "app/api/admin/test-email/route.ts",
    ]) {
      const src = readFileSync(file, "utf8")
      expect(src).not.toMatch(/plan_change|PlanChange|upgraded|Downgrade scheduled|\$149|\$49\b/i)
    }
  })
})
