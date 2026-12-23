import { expect, test } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/** The beta waitlist in admin: who is on it, where they came from, and nobody else can read it. */

const FULL = "sam@example.com"
const MASKED = "s•••@example.com"
const WAITLIST = [
  { id: "00000000-0000-0000-0000-0000000000a1", email: FULL, instagram_handle: "sam.trips", city: "san antonio", source: "waitlist:ig-bio", created_at: "2026-12-20T10:00:00Z", invited_at: null },
  { id: "00000000-0000-0000-0000-0000000000a2", email: "kai@example.org", instagram_handle: null, city: null, source: "waitlist", created_at: "2026-12-19T10:00:00Z", invited_at: "2026-12-21T10:00:00Z" },
]
const person = (admin: boolean) => ({ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: admin, role: admin ? "admin" : "user" })

test("an admin sees the list masked, and a reveal is logged", async ({ page, context, baseURL }) => {
  await resetMock(0, { profiles: [person(true)], admin_profiles: [person(true)], beta_waitlist: WAITLIST })
  await signIn(context, baseURL!)
  await page.goto("/admin/waitlist")

  await expect(page.getByTestId("waitlist-person")).toHaveCount(2, { timeout: 30_000 })
  await expect(page.getByRole("region", { name: "totals" })).toContainText("2 people on the list · 1 invited")
  await expect(page.getByText("ig-bio: 1")).toBeVisible()
  await expect(page.getByRole("link", { name: "@sam.trips" })).toHaveAttribute("href", "https://www.instagram.com/sam.trips/")
  expect(await page.content()).not.toContain(FULL)
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(sideways).toBeLessThanOrEqual(0)

  await page.getByRole("button", { name: `reveal email ${MASKED}` }).click()
  await expect(page.getByText(FULL)).toBeVisible()
  const { tables } = await mock()
  const entries = (tables.admin_audit_logs || []).filter((e: any) => e.action === "email_revealed")
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ actor_id: USER_ID, target_id: WAITLIST[0].id, metadata: { target_type: "waitlist" } })
})

test("someone who isn't an admin gets nothing, on the page or from the server", async ({ page, context, baseURL }) => {
  await resetMock(0, { profiles: [person(false)], beta_waitlist: WAITLIST })
  const signedOut = await page.request.get("/api/admin/waitlist")
  expect(signedOut.status()).toBe(401)
  await signIn(context, baseURL!)
  const refused = await page.request.get("/api/admin/waitlist")
  expect(refused.status()).toBe(403)
  expect(await refused.text()).not.toContain("example.com")
  await page.goto("/admin/waitlist")
  await expect(page.getByText("Access Denied")).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("waitlist-person")).toHaveCount(0)
})
