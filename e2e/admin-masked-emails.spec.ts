import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 81: admins see only what the job needs.
 *
 * The stand-in database plays migration 118: admin_profiles and
 * admin_email_logs hand back masked addresses; profiles and email_logs (read
 * by the server with the service role) hold the real ones.
 * Runs at 375px and on desktop.
 */

const DANI = "00000000-0000-0000-0000-0000000000d1"
const FULL = "dani@utsa.edu"
const MASKED = "d•••@utsa.edu"

const ADMIN = { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin" }
const DANI_ROW = { id: DANI, name: "dani", username: "dani", created_at: "2026-12-01T00:00:00Z", is_admin: false }

test.beforeEach(async ({ context, baseURL }) => {
  await resetMock(0, {
    profiles: [ADMIN, { ...DANI_ROW, email: FULL }],
    admin_profiles: [{ ...ADMIN, email: "t•••@example.com" }, { ...DANI_ROW, email: MASKED }],
    email_logs: [
      { id: "log-1", user_id: DANI, recipient_email: FULL, email_type: "welcome", subject: "you're in", status: "delivered", resend_id: "re_msg_123", metadata: { to: FULL }, created_at: "2026-12-10T10:00:00Z" },
    ],
    admin_email_logs: [
      { id: "log-1", user_id: DANI, recipient_email: MASKED, email_type: "welcome", subject: "you're in", status: "delivered", created_at: "2026-12-10T10:00:00Z" },
    ],
  })
  await signIn(context, baseURL!)
})

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

function watchForFullAddress(page: Page) {
  const seen: string[] = []
  page.on("response", async (res) => {
    if (res.url().includes("/api/admin/reveal-email")) return
    const body = await res.text().catch(() => "")
    if (body.includes(FULL)) seen.push(res.url())
  })
  return seen
}

test("the users page shows masked emails; reveal shows one and logs it", async ({ page }) => {
  const leaks = watchForFullAddress(page)
  await page.goto("/admin/users")
  await expect(page.getByText(MASKED).first()).toBeVisible({ timeout: 30_000 })
  expect(await page.content()).not.toContain(FULL)
  expect(leaks).toEqual([])

  await largestText(page)
  await page.getByRole("button", { name: `reveal email ${MASKED}` }).first().click()
  await expect(page.getByText(FULL).first()).toBeVisible()

  const { tables } = await mock()
  const entries = (tables.admin_audit_logs || []).filter((e: any) => e.action === "email_revealed")
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ actor_id: USER_ID, target_id: DANI, metadata: { target_type: "user", target_label: "@dani" } })
})

test("the email log keeps status, with the message id behind technical details", async ({ page }) => {
  const leaks = watchForFullAddress(page)
  await page.goto("/admin/communications")
  await expect(page.getByText("you're in").first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(MASKED).first()).toBeVisible()
  await expect(page.getByText("re_msg_123")).toHaveCount(0)
  await expect(page.getByText(/Resend Dashboard|RESEND_WEBHOOK_SECRET/)).toHaveCount(0)

  await page.getByRole("button", { name: "technical details" }).first().click()
  await expect(page.getByText("message id: re_msg_123")).toBeVisible()
  expect(await page.content()).not.toContain(FULL)
  expect(leaks).toEqual([])
})

test("messaging oversight is gone", async ({ page }) => {
  const res = await page.goto("/admin/messaging")
  expect(res?.status()).toBe(404)
})
