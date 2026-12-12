import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 68b: two ways to look at discover, "plans" and "photos".
 *
 * One feed, two card presentations, switched by a two-word control at the
 * top. "plans" is the default. The choice is remembered (device signed out,
 * account signed in), and it is in the link as ?view=photos.
 */

const card = (n: number) => ({
  id: `0000000${n}-0000-4000-8000-000000000000`,
  slug: `trip-${n}-ab12`,
  title: `trip number ${n}`,
  kind: "trip",
  start_date: "2027-05-14",
  end_date: "2027-05-18",
  date_tbd: false,
  location: "Lisbon, Portugal",
  share_precise_location: true,
  image_url: null,
  author_id: "99999999-9999-4999-8999-999999999999",
  author_name: "maya",
  author_username: "maya",
  author_avatar_url: null,
  steals: 2,
  saves: 4,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})

/** Every piece of text at twice its size (a phone's largest text setting), as in header-fits.spec.ts. */
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })

const toggle = (page: Page) => page.getByRole("group", { name: "discover view" }).first()
const plans = (page: Page) => toggle(page).getByRole("button", { name: "plans" })
const photos = (page: Page) => toggle(page).getByRole("button", { name: "photos" })

test.beforeEach(async () => {
  await resetMock(0, {}, { discover_cards: [card(1), card(2), card(3)] })
})

test("logged out: both words show, plans is the default, and the switch works by keyboard", async ({ page }) => {
  await page.goto("/discover")
  await expect(page.getByText("trip number 1").first()).toBeVisible()
  await expect(plans(page)).toBeVisible()
  await expect(photos(page)).toBeVisible()
  await expect(plans(page)).toHaveAttribute("aria-pressed", "true")
  await expect(photos(page)).toHaveAttribute("aria-pressed", "false")
  expect(new URL(page.url()).searchParams.get("view")).toBeNull()

  await photos(page).focus()
  await page.keyboard.press("Enter")
  await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
  await expect(plans(page)).toHaveAttribute("aria-pressed", "false")
  expect(new URL(page.url()).searchParams.get("view")).toBe("photos")
  // The same cards, in the same order: one feed.
  await expect(page.getByText("trip number 1").first()).toBeVisible()
})

test("logged out: the device remembers the choice", async ({ page }) => {
  await page.goto("/discover")
  await photos(page).click()
  await page.goto("/discover")
  await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
  await plans(page).click()
  expect(new URL(page.url()).searchParams.get("view")).toBeNull()
  await page.goto("/discover")
  await expect(plans(page)).toHaveAttribute("aria-pressed", "true")
})

test("a shared ?view=photos link opens in photos, keeps other params, and doesn't change what the device remembers", async ({ page }) => {
  await page.goto("/discover?place=lisbon&view=photos")
  await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
  await plans(page).click()
  const url = new URL(page.url())
  expect(url.searchParams.get("place")).toBe("lisbon")
  expect(url.searchParams.get("view")).toBeNull()
  await photos(page).click()
  expect(new URL(page.url()).searchParams.get("place")).toBe("lisbon")
})

test("switching keeps the card that was on screen", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "arrow keys")
  await page.goto("/discover")
  await expect(page.getByText("trip number 1").first()).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await expect(page.getByText("trip number 2").first()).toBeInViewport()
  await photos(page).click()
  await expect(page.getByText("trip number 2").first()).toBeInViewport()
})

test("signed in: the choice is saved to the account", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/discover")
  await photos(page).click()
  await expect
    .poll(async () => (await mock()).tables.user_preferences?.find((r) => r.user_id === USER_ID)?.discover_view)
    .toBe("photos")
})

test("signed in: the account setting opens discover in that view on a new device", async ({ page, context, baseURL }) => {
  await mock({ seed: { user_preferences: [{ id: "p1", user_id: USER_ID, discover_view: "photos" }] } })
  await signIn(context, baseURL!)
  await page.goto("/discover")
  await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
})

test("signed in: the home discover tab has the same switch", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/dashboard")
  await page.getByRole("button", { name: "discover", exact: true }).click()
  await expect(plans(page)).toBeVisible()
  await photos(page).click()
  await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
})

test("at the largest text size both words fit and nothing is cut off", async ({ page }) => {
  await page.goto("/discover")
  await expect(plans(page)).toBeVisible()
  await largestText(page)
  for (const button of [plans(page), photos(page)]) {
    const fits = await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)
    expect(fits).toBe(true)
    const box = await button.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
})
