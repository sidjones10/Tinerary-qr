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

// Story 93 hides the switch until a third of plans have cover photos. These
// tests are about the switch itself, so the site setting says always show it.
const SWITCH_ALWAYS = [{ key: "discover.photos_switch_min_percent", title: "x", body: "0" }]
const ONE_PHOTO = () => [{ id: "66666669-0000-4000-8000-000000000000", itinerary_id: card(3).id, kind: "photo", url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='6'/%3E", position: 0, under_review: false }]

test.beforeEach(async () => {
  await resetMock(0, { site_content: SWITCH_ALWAYS, itinerary_cover_media: ONE_PHOTO() }, { discover_cards: [card(1), card(2), card(3)] })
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

// Story 66's cover photos, drawn two ways.
const pic = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="${fill}"/></svg>`)}`
const photosFor = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `6666666${n}-0000-4000-8000-00000000000${i}`,
    itinerary_id: card(n).id,
    kind: "photo",
    url: pic(i % 2 ? "#ffffff" : "#222222"),
    position: i,
    under_review: false,
  }))

test.describe("with cover photos", () => {
  test.beforeEach(async ({ page }) => {
    // Story 67's one-time hint would cover the cards; it has its own tests.
    await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
    // Plan 1 has no photos, plan 2 has three.
    await resetMock(0, { itinerary_cover_media: photosFor(2, 3), site_content: SWITCH_ALWAYS }, { discover_cards: [card(1), card(2), card(3)] })
  })

  const cardEl = (page: Page, n: number) => page.locator(`li[data-slide]`).filter({ has: page.locator(`[data-card-id="${card(n).id}"]`) })

  test("photos view: a plan with photos is the media card, a plan without is its plan card, never an empty panel", async ({ page }) => {
    await page.goto("/discover?view=photos")
    await expect(cardEl(page, 2)).toHaveAttribute("data-view", "media")
    await expect(cardEl(page, 2).locator("[data-media-card]")).toHaveCount(1)
    await expect(cardEl(page, 1)).toHaveAttribute("data-view", "plan")
    await expect(cardEl(page, 1).locator("[data-media-card]")).toHaveCount(0)
    await expect(cardEl(page, 1).getByRole("link", { name: /steal this trip/ })).toHaveCount(1)
  })

  test("plans view: the same plan shows its first photo as the cover with a \"3 photos\" label that switches to photos at that card", async ({ page }) => {
    await page.goto("/discover")
    await expect(cardEl(page, 2)).toHaveAttribute("data-view", "plan")
    await expect(cardEl(page, 2).locator("[data-media-card]")).toHaveCount(0)
    await expect(cardEl(page, 2).locator("img").first()).toHaveAttribute("src", /^data:image\/svg/)
    const label = cardEl(page, 2).getByRole("button", { name: /3 photos/ })
    await expect(label).toHaveText("3 photos")
    // Plans without photos have no label.
    await expect(cardEl(page, 1).getByRole("button", { name: /photos/ })).toHaveCount(0)
    await label.click()
    await expect(photos(page)).toHaveAttribute("aria-pressed", "true")
    expect(new URL(page.url()).searchParams.get("view")).toBe("photos")
    await expect(cardEl(page, 2).locator("[data-media-card]")).toBeInViewport()
  })

  test("the same cards in both views; photos view puts plans without a cover after the ones with one (story 93)", async ({ page }) => {
    const order = () => page.locator("li[data-slide] > [data-card-id]").evaluateAll((els) => els.map((el) => el.getAttribute("data-card-id")))
    await page.goto("/discover")
    await expect(cardEl(page, 1)).toBeVisible()
    expect(await order()).toEqual([1, 2, 3].map((n) => card(n).id))
    await photos(page).click()
    await expect(cardEl(page, 2)).toHaveAttribute("data-view", "media")
    expect(await order()).toEqual([2, 1, 3].map((n) => card(n).id))
  })
})

test("story 67's one-time hint waits for a card drawn with its photos", async ({ page }) => {
  await resetMock(0, { itinerary_cover_media: photosFor(1, 3), site_content: SWITCH_ALWAYS }, { discover_cards: [card(1), card(2)], discover_card_origins: [] })
  await page.goto("/discover")
  await expect(page.locator(`[data-card-id="${card(1).id}"]`).first()).toBeVisible()
  // Plans view: plan 1 has photos but is drawn as a plan card, so no hint yet.
  await page.waitForTimeout(500)
  await expect(page.getByText("two ways to move")).toHaveCount(0)
  await photos(page).click()
  await expect(page.getByText("two ways to move")).toBeVisible()
})
