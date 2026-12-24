import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock } from "./helpers"

/**
 * Story 54: sending the link does not cost seven fields.
 *
 * Signed out, "add people" asks for an email address and nothing else.
 * Each test runs at 375px and on desktop.
 */

let visitor = 0
test.beforeEach(async ({ context }) => {
  await resetMock()
  // Each test is its own visitor to the server's per-address limit.
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${visitor}` })
})

async function buildPlan(page: Page, title = "Sam's Birthday"): Promise<void> {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill(title)
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("Dinner at Loro")
  await page.locator("#plan-title").focus()
  await page.getByRole("button", { name: "add people" }).click()
}

/** The sign-in link in the newest email to this address. */
async function emailedLink(to: string): Promise<string> {
  const { emails } = await mock()
  const mail = [...emails].reverse().find((m) => [m.to].flat().includes(to))
  expect(mail, `an email to ${to}`).toBeTruthy()
  const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(mail!.html)?.[1]
  expect(href).toBeTruthy()
  return href!.replace(/&amp;/g, "&")
}

test("add people asks for one thing: an email address", async ({ page }) => {
  await buildPlan(page)
  // Still on the plan, not sent off to a sign-up page.
  expect(new URL(page.url()).pathname).toBe("/start/plan")
  const gate = page.getByRole("region", { name: "where should we save it?" })
  await expect(gate).toBeVisible()
  await expect(gate.locator("input")).toHaveCount(1)
  await expect(gate.getByLabel("email")).toHaveAttribute("type", "email")
  await expect(gate.locator('input[type="password"], input[type="checkbox"], select')).toHaveCount(0)
  await expect(gate.getByText(/date of birth|password rules|confirm password/i)).toHaveCount(0)
  // Apple and Google are only offered where they are switched on.
  await expect(gate.getByRole("button", { name: /continue with/ })).toHaveCount(0)
  // Everything on the panel is lowercase.
  const text = await gate.innerText()
  expect(text).toBe(text.toLowerCase())
})

test("apple and google are offered when they are switched on", async ({ page }) => {
  await mock({ providers: { apple: true, google: true } })
  await buildPlan(page)
  await expect(page.getByRole("button", { name: "continue with Apple" })).toBeVisible()
  await expect(page.getByRole("button", { name: "continue with Google" })).toBeVisible()
})

test("a new email address: nobody is signed in on the spot; the emailed link saves the plan to that account", async ({ page }) => {
  await buildPlan(page)
  await page.getByLabel("email").fill("New.Person@Example.com")
  await page.getByRole("button", { name: "add people" }).click()

  // Story 94: a new address waits for its owner to open the link, like any other.
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  expect((await page.context().cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  expect((await mock()).tables.itineraries ?? []).toHaveLength(0)
  await page.goto(await emailedLink("new.person@example.com"))

  // Story 70: the name comes first, then the link.
  await page.getByLabel("what should your friends call you?").fill("Sam", { timeout: 20_000 })
  await page.getByRole("button", { name: "save", exact: true }).click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/\/(p|event)\//).filter({ visible: true }).first()).toBeVisible()
  // Story 65: the same choices as the add people sheet, reachable at the largest text.
  for (const target of [
    page.getByRole("button", { name: "copy link" }),
    page.getByRole("link", { name: "email it" }),
    page.getByText("anyone with this link can answer. no sign-up, just a first name."),
  ]) {
    await expect(target).toBeVisible()
  }
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: `test-results/story-65/add-your-people-largest-text-${test.info().project.name}.png`, fullPage: true })

  const state = await mock()
  const account = state.users.find((u) => u.email === "new.person@example.com")
  expect(account, "an account for the address").toBeTruthy()
  const made = state.tables.itineraries ?? []
  expect(made).toHaveLength(1)
  expect(made[0].user_id).toBe(account!.id)
  expect(made[0].title).toBe("Sam's Birthday")
  // No password was asked for or set, and a sign-in link went to the address.
  expect(state.emails.some((m) => [m.to].flat().includes("new.person@example.com") && /auth\/confirm/.test(m.html))).toBe(true)
})

test("an email that already has an account: nobody is signed in on the spot, and the emailed link brings the plan back on another device", async ({ page, browser, baseURL }) => {
  await buildPlan(page, "Lake Day")
  await page.getByLabel("email").fill("tester@example.com")
  await page.getByRole("button", { name: "add people" }).click()

  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible()
  await expect(page.getByText("tester@example.com")).toBeVisible()
  // Not signed in, and nothing made yet.
  expect((await page.context().cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  expect((await mock()).tables.itineraries ?? []).toHaveLength(0)

  // Another device: a fresh browser with nothing saved in it.
  const link = await emailedLink("tester@example.com")
  const other = await browser.newContext({ baseURL, viewport: page.viewportSize()! })
  const phone = await other.newPage()
  await phone.goto(link)
  await expect(phone.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  const made = (await mock()).tables.itineraries ?? []
  expect(made).toHaveLength(1)
  expect(made[0].title).toBe("Lake Day")
  expect((await mock()).tables.activities?.map((a) => a.title)).toEqual(["Dinner at Loro"])

  // The link works once.
  const third = await browser.newContext({ baseURL })
  const again = await third.newPage()
  await again.goto(link)
  await expect(again.getByText(/that link has expired or was already used/)).toBeVisible()
  await other.close()
  await third.close()
})

test("the draft survives leaving and coming back before the email is answered", async ({ page }) => {
  await buildPlan(page, "Lake Day")
  await page.getByLabel("email").fill("tester@example.com")
  await page.getByRole("button", { name: "add people" }).click()
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible()

  await page.goto("/")
  await page.goto("/start/plan?type=event")
  await expect(page.locator("#plan-title")).toHaveValue("Lake Day")
})

test("opening the emailed link shows the address is theirs and ends any other session on the account", async ({ page, browser, baseURL }) => {
  await buildPlan(page)
  await page.getByLabel("email").fill("mine@example.com")
  await page.getByRole("button", { name: "add people" }).click()
  // Story 94: the new account exists but nobody holds a session on it yet.
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  expect((await page.context().cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  expect((await mock()).users.find((u) => u.email === "mine@example.com")?.app_metadata.email_unverified).toBe(true)

  const other = await browser.newContext({ baseURL })
  const phone = await other.newPage()
  await phone.goto(await emailedLink("mine@example.com"))
  // Story 70: a new account names itself before the link is shown.
  await expect(phone.getByLabel("what should your friends call you?")).toBeVisible({ timeout: 20_000 })
  const state = await mock()
  const account = state.users.find((u) => u.email === "mine@example.com")!
  expect(account.app_metadata.email_unverified).toBe(false)
  expect(state.signOuts).toContainEqual({ user: account.id, scope: "others" })
  await other.close()
})

test("something that is not an email address is refused in plain words", async ({ page }) => {
  await buildPlan(page)
  await page.getByLabel("email").fill("not an email")
  await page.getByRole("button", { name: "add people" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "that doesn’t look like an email address" })).toBeVisible()
  expect((await mock()).users).toHaveLength(1)
})
