import { createHmac } from "node:crypto"
import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 115: one saved answer to "do you want marketing emails?". The
 * email's buttons save it, settings shows and changes it, and the full
 * sign-up page hands it to the database with the account.
 */

const SHOTS = process.env.SHOTS_DIR
async function shot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` })
}

// The same signing as lib/marketing-unsubscribe.ts, with the test server's key.
const KEY = process.env.UNSUBSCRIBE_SECRET || "service-role-key"
const token = (purpose: string) => createHmac("sha256", KEY).update(`${purpose}:v1:${USER_ID}`).digest("base64url")
const link = (answer: string, purpose = "marketing-answer") => `/marketing-emails?u=${USER_ID}&t=${token(purpose)}&answer=${answer}`
const saved = async () => (await mock()).tables.profiles.find((p) => p.id === USER_ID)?.marketing_choice
const records = async () => (await mock()).tables.consent_records?.filter((r) => r.consent_type === "marketing") ?? []

test.beforeEach(() => resetMock())

test("one tap on yes saves it, says so, and it can be changed there", async ({ page }) => {
  await page.goto(link("yes"))
  await expect(page.getByRole("heading", { name: "you said yes" })).toBeVisible()
  expect(await saved()).toBe("yes")
  expect(await records()).toHaveLength(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await shot(page, "2-said-yes")

  await page.getByRole("button", { name: "change it to no thanks" }).click()
  await expect(page.getByRole("heading", { name: "you said no thanks" })).toBeVisible()
  expect(await saved()).toBe("no")
})

test("one tap on no thanks saves a no", async ({ page }) => {
  await page.goto(link("no"))
  await expect(page.getByRole("heading", { name: "you said no thanks" })).toBeVisible()
  expect(await saved()).toBe("no")
  await shot(page, "3-said-no")
})

test("a mail scanner that only opens the links answers for nobody", async ({ request }) => {
  for (const answer of ["yes", "no"]) expect((await request.get(link(answer))).status()).toBe(200)
  expect(await saved()).toBeUndefined()
  expect(await records()).toHaveLength(0)
})

test("a forged link, or an unsubscribe link, can't say yes", async ({ page }) => {
  await page.goto(link("yes", "marketing-unsubscribe"))
  await expect(page.getByRole("heading", { name: "this link doesn’t work" })).toBeVisible()
  expect(await saved()).toBeUndefined()
})

test("settings shows no answer picked, saves nothing nobody chose, then saves the choice", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/settings?section=notifications")
  const yes = page.getByRole("button", { name: "yes, send them" })
  const no = page.getByRole("button", { name: "no thanks" })
  await expect(yes).toBeEnabled({ timeout: 20_000 })
  await expect(yes).toHaveAttribute("aria-pressed", "false")
  await expect(no).toHaveAttribute("aria-pressed", "false")

  const save = page.getByRole("button", { name: /save preferences/i })
  await save.click()
  await expect.poll(async () => (await mock()).log.some((l) => l.table === "user_preferences" && l.method === "POST")).toBe(true)
  await expect(save).toBeEnabled()
  expect(await records()).toHaveLength(0)

  await yes.click()
  await yes.scrollIntoViewIfNeeded()
  await shot(page, "4-settings")
  await save.click()
  await expect.poll(saved).toBe("yes")
  await page.reload()
  await expect(yes).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 })
})

test("the full sign-up page hands over the birth date and the marketing answer with the account", async ({ page }) => {
  let sent: any = null
  await page.route("**/auth/v1/signup**", async (route) => {
    if (route.request().method() === "POST") sent = route.request().postDataJSON()
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: { id: USER_ID, aud: "authenticated", email: "new@example.com", app_metadata: {}, user_metadata: {}, identities: [{}], created_at: "2026-12-24T00:00:00Z" } })
  })
  await page.goto("/auth?tab=signup")
  const tab = page.getByRole("tab", { name: /sign up/i })
  if (await tab.isVisible()) await tab.click()
  await page.locator("#signup-email").fill("new@example.com")
  await page.locator("#signup-username").fill("newperson")
  for (const [i, option] of ["February", "03", "2000"].entries()) {
    await page.getByRole("combobox").nth(i).click()
    await page.getByRole("option", { name: new RegExp(`^0?${option.replace(/^0/, "")}$`) }).first().click()
  }
  await page.locator("#signup-password").fill("Passw0rdy")
  await page.locator("#signup-confirm-password").fill("Passw0rdy")
  for (const box of ["#tos", "#privacy", "#marketing"]) await page.locator(box).click()
  await page.getByRole("button", { name: "Create Account" }).click()
  await expect.poll(() => sent?.data?.marketing).toBe("yes")
  expect(sent.data).toMatchObject({ signup: "form", date_of_birth: "2000-02-03", tos_accepted: true })
  expect(sent.data.legal_version).toBeTruthy()
})
