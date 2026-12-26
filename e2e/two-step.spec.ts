import { expect, test } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/** Two-step sign-in (lib/two-step.ts). The stand-in's right code is 123456. */
const me = (isAdmin: boolean) => ({ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: isAdmin, role: isAdmin ? "admin" : "user", created_at: "2026-01-01" })
const seed = (isAdmin: boolean) => resetMock(0, { profiles: [me(isAdmin)], admin_profiles: [me(isAdmin)] })
const factor = (status: string) => ({ id: "99999999-0000-4000-8000-000000000001", friendly_name: "Authenticator app", factor_type: "totp", status })

test("an admin with an unfinished setup finishes it and gets in", async ({ page, context, baseURL }) => {
  await seed(true)
  await mock({ factors: [factor("unverified")] })
  await signIn(context, baseURL!, "aal1")
  expect((await page.request.get("/api/admin/stats")).status()).toBe(403)

  await page.goto("/admin/communications")
  await expect(page.getByRole("heading", { name: "set up two-step sign-in" })).toBeVisible()
  await page.getByRole("button", { name: "start setup" }).click()
  await expect(page.getByText("TESTSECRETKEY")).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/setup-${test.info().project.name}.png`, fullPage: true })
  await page.getByLabel("six-digit code").fill("123456")
  await page.getByRole("button", { name: "continue" }).click()

  await expect(page).toHaveURL(/\/admin\/communications$/)
  await expect(page.getByRole("banner").getByText("admin area")).toBeVisible()
  expect((await page.request.get("/api/admin/stats")).status()).toBe(200)
})

test("a wrong code is refused, the right one opens the page", async ({ page, context, baseURL }) => {
  await seed(false)
  await mock({ factors: [factor("verified")] })
  await signIn(context, baseURL!, "aal1")
  await page.goto("/settings")
  await expect(page.getByRole("heading", { name: "enter your code" })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/code-${test.info().project.name}.png`, fullPage: true })

  await page.getByLabel("six-digit code").fill("000000")
  await page.getByRole("button", { name: "continue" }).click()
  await expect(page.getByText("Invalid TOTP code entered")).toBeVisible()
  await page.goto("/settings")
  await expect(page).toHaveURL(/\/auth\/code/)

  await page.getByLabel("six-digit code").fill("123456")
  await page.getByRole("button", { name: "continue" }).click()
  await expect(page).toHaveURL(/\/settings$/)
})
