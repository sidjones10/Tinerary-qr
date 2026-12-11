import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 37: help that matches the product.
 *
 * Settings → help & support describes the flow that exists (start something,
 * send the link, a first name, extras under the plan), offers lowercase
 * subjects with no "payment problem", and only says "request submitted" once
 * the request is saved as a support ticket.
 */

/** Every piece of text at twice its size, whatever unit it was written in. */
async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function openHelp(page: Page) {
  await page.goto("/settings?section=help")
  await expect(page.getByText("how do my friends join?")).toBeVisible()
}

test.beforeEach(async () => {
  await resetMock()
})

test("a signed-out visitor is not shown the help form", async ({ page }) => {
  await page.goto("/settings?section=help")
  await expect(page.getByText("how do my friends join?")).toHaveCount(0)
})

test("the faq describes the current flow, not the old tabs", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await openHelp(page)
  // The faq block only: "start something" is also in the site header.
  const faq = page.getByRole("heading", { name: "frequently asked questions" }).locator("xpath=..")
  const text = (await faq.innerText()).toLowerCase()
  expect(text).toContain("start something")
  expect(text).toContain("send the link")
  expect(text).toContain("first name")
  expect(text).toContain("extras")
  expect(text).not.toContain("invite more friends")
  expect(text).not.toMatch(/"people" tab|"expenses" tab/)
})

test("subjects are lowercase and there is no payment problem", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await openHelp(page)
  await page.getByRole("combobox", { name: "subject" }).click()
  const options = await page.getByRole("option").allInnerTexts()
  expect(options).toEqual(["general inquiry", "account issue", "feature request", "bug report"])
})

test("sending saves a ticket, then shows a confirmation", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await openHelp(page)
  await page.getByRole("combobox", { name: "subject" }).click()
  await page.getByRole("option", { name: "bug report" }).click()
  await page.getByLabel("message").fill("the map on my trip is blank")
  await page.getByRole("button", { name: "submit request" }).click()

  await expect(page.getByRole("status")).toContainText("request submitted")
  const { tables } = await mock()
  expect(tables.support_tickets).toHaveLength(1)
  expect(tables.support_tickets[0]).toMatchObject({
    user_id: USER_ID,
    subject: "bug report",
    message: "the map on my trip is blank",
  })
})

test("a request that fails to save shows no confirmation", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await openHelp(page)
  await page.getByRole("button", { name: "submit request" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "pick a subject." })).toBeVisible()
  await expect(page.getByRole("status").filter({ hasText: "request submitted" })).toHaveCount(0)
  expect((await mock()).tables.support_tickets ?? []).toHaveLength(0)
})

test("at the largest text size nothing runs off the side", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await openHelp(page)
  await doubleAllText(page)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.getByText("how do my friends join?").scrollIntoViewIfNeeded()
  await page.screenshot({ path: `/tmp/help-largest-${page.viewportSize()!.width}.png`, fullPage: true })
})
