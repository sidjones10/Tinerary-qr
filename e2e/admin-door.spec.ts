import { expect, test } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/** /admin is a page that doesn't exist for anyone but an admin (lib/admin-door.ts). */
const person = (isAdmin: boolean) => ({ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: isAdmin, role: isAdmin ? "admin" : "user", created_at: "2026-01-01" })
const seed = (isAdmin: boolean) => resetMock(0, { profiles: [person(isAdmin)], admin_profiles: [person(isAdmin)] })

test("a signed-in person who isn't an admin gets the not-found page", async ({ page, context, baseURL }) => {
  await seed(false)
  await signIn(context, baseURL!)
  const missing = await page.goto("/no-such-page/here")
  const lost = page.getByText("this one’s off the map")
  await expect(lost).toBeVisible()
  expect(missing?.status()).toBe(404)
  for (const path of ["/admin", "/admin/communications"]) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(404)
    await expect(lost, path).toBeVisible()
    await expect(page.getByText("admin area"), path).toHaveCount(0)
  }
})

test("signed out, /admin asks for a sign-in", async ({ page }) => {
  await page.goto("/admin")
  await expect(page).toHaveURL(/\/auth\?redirectTo=%2Fadmin/)
})

test("an admin gets in", async ({ page, context, baseURL }) => {
  await seed(true)
  await signIn(context, baseURL!)
  expect((await page.goto("/admin/communications"))?.status()).toBe(200)
  await expect(page.getByRole("banner").getByText("admin area")).toBeVisible()
})
