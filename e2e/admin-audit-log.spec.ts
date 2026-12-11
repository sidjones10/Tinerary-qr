import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 79: the audit log shows what admins did.
 *
 * On 11 Dec the page said "No audit logs yet" over a table holding 8 entries.
 * Here an admin opens the page with entries in the table and sees them,
 * newest first, filters by person and by action, and sees before/after.
 * Opening the admin area is itself recorded. Each test runs at 375px and on
 * desktop; one also at the largest text size.
 */

const DANI = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

const ENTRIES = [
  // Newest first, as the database returns them.
  {
    id: "e4",
    actor_id: DANI,
    action: "admin_granted",
    target_id: "u-9",
    metadata: { target_type: "user", target_label: "laurenm", before: { is_admin: false }, after: { is_admin: true }, source: "database" },
    created_at: "2026-12-11T08:00:00Z",
  },
  { id: "e3", actor_id: USER_ID, action: "bulk_email_dry_run", target_id: null, metadata: { subject: "what's new", count: 1 }, created_at: "2026-12-11T06:59:00Z" },
  { id: "e2", actor_id: USER_ID, action: "delete_user", target_id: "u-1", metadata: {}, created_at: "2026-05-15T03:45:07Z" },
  { id: "e1", actor_id: USER_ID, action: "send_email", target_id: null, metadata: { subject: "hi" }, created_at: "2026-03-10T21:22:36Z" },
]

test.beforeEach(async ({ context, baseURL }) => {
  await resetMock(0, {
    profiles: [
      { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin" },
      { id: DANI, name: "Dani", username: "dani", is_admin: true, role: "admin" },
    ],
    admin_audit_logs: ENTRIES,
  })
  await signIn(context, baseURL!)
})

/** Pretend this browser already reported signing in, so the list holds only the seeded entries. */
async function alreadySignedIn(page: Page) {
  await page.addInitScript((id) => sessionStorage.setItem(`tinerary-admin-signed-in:${id}`, "earlier"), USER_ID)
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

test("the entries that exist are listed, newest first, with who and what", async ({ page }) => {
  await alreadySignedIn(page)
  await page.goto("/admin/audit-log")
  const items = page.locator("main ol > li")
  await expect(items).toHaveCount(4, { timeout: 30_000 })
  await expect(page.getByText(/no audit logs yet/i)).toHaveCount(0)
  await expect(items.nth(0)).toContainText("Dani")
  await expect(items.nth(0)).toContainText("gave admin to")
  await expect(items.nth(0)).toContainText("@laurenm")
  // before / after
  await expect(items.nth(0)).toContainText("is admin")
  await expect(items.nth(0)).toContainText("false")
  await expect(items.nth(0)).toContainText("true")
  await expect(items.nth(1)).toContainText("ran a bulk email dry run")
  await expect(items.nth(1)).toContainText("subject: what's new")
  await expect(items.nth(2)).toContainText("deleted a user")
  // Nothing on the page edits or removes an entry.
  await expect(page.getByRole("button", { name: /delete|remove|edit/i })).toHaveCount(0)
})

test("filters by person and by action", async ({ page }) => {
  await alreadySignedIn(page)
  await page.goto("/admin/audit-log")
  await expect(page.locator("main ol > li")).toHaveCount(4, { timeout: 30_000 })

  await page.getByLabel("person").selectOption({ label: "Dani" })
  await expect(page.locator("main ol > li")).toHaveCount(1)
  await expect(page.locator("main ol > li").first()).toContainText("gave admin to")

  await page.getByRole("button", { name: "clear filters" }).click()
  await expect(page.locator("main ol > li")).toHaveCount(4)

  await page.getByLabel("action").selectOption({ label: "deleted a user" })
  await expect(page.locator("main ol > li")).toHaveCount(1)
  await expect(page.locator("main ol > li").first()).toContainText("deleted a user")
})

test("opening the admin area is recorded as the signed-in admin", async ({ page }) => {
  await page.goto("/admin/audit-log")
  await expect(page.locator("main ol > li").first()).toBeVisible({ timeout: 30_000 })
  await expect
    .poll(async () => (await mock()).tables.admin_audit_logs.filter((r: any) => r.action === "admin_sign_in").length)
    .toBe(1)
  const entry = (await mock()).tables.admin_audit_logs.find((r: any) => r.action === "admin_sign_in")
  expect(entry.actor_id).toBe(USER_ID)
  // Once per browser session, not on every page.
  await page.goto("/admin")
  await page.goto("/admin/audit-log")
  await expect(page.locator("main ol > li").first()).toBeVisible({ timeout: 30_000 })
  expect((await mock()).tables.admin_audit_logs.filter((r: any) => r.action === "admin_sign_in")).toHaveLength(1)
})

test("at the largest text the entries stay readable and nothing runs off the screen", async ({ page }, info) => {
  await alreadySignedIn(page)
  await page.goto("/admin/audit-log")
  await expect(page.locator("main ol > li")).toHaveCount(4, { timeout: 30_000 })
  await largestText(page)
  const logOverflow = await page.locator("main ol").evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(logOverflow).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `/tmp/audit-${info.project.name}-largest.png`, fullPage: false })
})

test("signed out, neither the page nor the list shows any entry", async ({ browser, baseURL }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const res = await page.request.get(`${baseURL}/api/admin/audit-log`)
  expect(res.status()).toBe(401)
  await page.goto(`${baseURL}/admin/audit-log`)
  await page.waitForLoadState("networkidle")
  await expect(page.getByText("gave admin to")).toHaveCount(0)
  await context.close()
})
