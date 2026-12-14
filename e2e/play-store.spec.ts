import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn } from "./helpers"

/**
 * Story 106: the public delete-account page Play links to, the offline page,
 * the link file Android checks and the service worker's offline fallback.
 * Phone (375px) and desktop are the two projects; "largest text" doubles
 * every element's font size.
 */

async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function fitsSideways(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
}

for (const signedIn of [false, true]) {
  test(`/delete-account explains deletion ${signedIn ? "signed in" : "signed out"}`, async ({ page, context, baseURL }) => {
    await resetMock()
    if (signedIn) await signIn(context, baseURL!)
    await page.goto("/delete-account")
    await expect(page).toHaveURL(/\/delete-account$/)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("delete your tinerary account")
    const main = page.getByRole("main")
    await expect(main).toContainText("tinerary is made by tinerary llc.")
    await expect(main).toContainText("open settings, then account.")
    await expect(main).toContainText("30 days after you ask")
    await expect(main).toContainText("what we keep")
    await expect(main.getByRole("link", { name: "sign in and go to account settings" })).toHaveAttribute(
      "href",
      "/auth?redirectTo=%2Fsettings%3Fsection%3Daccount",
    )
    await fitsSideways(page)
    await doubleAllText(page)
    await fitsSideways(page)
    await expect(main.getByText("what we keep")).toBeVisible()
  })
}

test("/offline says the one line", async ({ page }) => {
  await page.goto("/offline")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("you're offline. your plans will be here when you're back.")
  await doubleAllText(page)
  await fitsSideways(page)
})

test("assetlinks.json names com.tinerary.app, as json, with no redirect", async ({ request }) => {
  const res = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 })
  expect(res.status()).toBe(200)
  expect(res.headers()["content-type"]).toContain("application/json")
  const [statement] = await res.json()
  expect(statement.target.package_name).toBe("com.tinerary.app")
})

test("a page that can't load shows the offline page", async ({ page, context }) => {
  await page.goto("/delete-account")
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  // The worker takes over once it is active; reload so it controls the page.
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.goto("/p/anything").catch(() => null)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("you're offline. your plans will be here when you're back.")
  await context.setOffline(false)
})
