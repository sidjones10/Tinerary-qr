import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn } from "./helpers"

/**
 * Story 104: the terms and the privacy page describe the product that exists,
 * read at 375px and desktop, signed in and out, and at the largest text size.
 */

async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function noSidewaysScroll(page: Page) {
  // Tables may scroll inside their own box; the page itself must not.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(wide).toBeLessThanOrEqual(1)
}

const body = (page: Page) => page.locator("article section:not([aria-labelledby=what-changed])")

const shots = process.env.STORY_104_SHOTS

test.beforeEach(async () => {
  await resetMock()
})

for (const signedIn of [false, true]) {
  const who = signedIn ? "signed in" : "signed out"

  test(`terms open with the plain line about money (${who})`, async ({ page, context, baseURL }, info) => {
    if (signedIn) await signIn(context, baseURL!)
    await page.goto("/terms")
    await expect(page.getByRole("heading", { level: 1, name: "terms of service" })).toBeVisible()
    await expect(page.getByText("tinerary is free. there is nothing to buy on it today. if that changes, we will tell you first.")).toBeVisible()
    // The "what changed" note names what was taken out; the terms themselves must not offer it.
    await expect(body(page).getByText(/\$49|\$399|commission|stripe/i)).toHaveCount(0)
    await noSidewaysScroll(page)
    if (shots && !signedIn) await page.screenshot({ path: `${shots}/terms-${info.project.name}.png`, fullPage: false })
    await doubleAllText(page)
    await noSidewaysScroll(page)
    if (shots && !signedIn) await page.screenshot({ path: `${shots}/terms-largest-text-${info.project.name}.png` })
  })

  test(`privacy names who sees what and every email (${who})`, async ({ page, context, baseURL }, info) => {
    if (signedIn) await signIn(context, baseURL!)
    await page.goto("/privacy")
    await expect(page.getByRole("heading", { level: 1, name: "privacy policy" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "4. who sees what on tinerary" })).toBeVisible()
    await expect(page.getByRole("cell", { name: "sign-in alert" })).toBeVisible()
    await expect(page.getByRole("cell", { name: "Supabase" })).toBeVisible()
    await expect(body(page).getByText(/google analytics|gps/i)).toHaveCount(0)
    await noSidewaysScroll(page)
    if (shots && !signedIn) {
      await page.getByRole("heading", { name: "4. who sees what on tinerary" }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${shots}/privacy-who-sees-${info.project.name}.png` })
    }
    await doubleAllText(page)
    await noSidewaysScroll(page)
    if (shots && !signedIn) await page.screenshot({ path: `${shots}/privacy-largest-text-${info.project.name}.png` })
  })
}

test("settings links to the terms and the privacy page, and has no business tab", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/settings")
  await expect(page.getByRole("link", { name: "terms", exact: true })).toHaveAttribute("href", "/terms")
  await expect(page.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/privacy")
  await expect(page.getByRole("button", { name: "business" })).toHaveCount(0)
  await page.goto("/settings?section=business")
  await expect(page.getByText(/\$49/)).toHaveCount(0)
})
