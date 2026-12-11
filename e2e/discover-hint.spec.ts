import { expect, test, type Browser } from "@playwright/test"
import { resetMock } from "./helpers"

/**
 * Story 61: discover on a phone.
 *
 * A touch screen has no arrow keys, so it is told to swipe. The arrow-key
 * hint is only shown where there is a mouse or trackpad, which is where a
 * keyboard is. Screen width does not decide it: a phone on its side and a
 * tablet are wide, and a narrow desktop window still has a keyboard.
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

// Each test opens its own window at its own size, so one run of them is enough.
test.beforeEach(async ({}, info) => {
  test.skip(info.project.name !== "phone", "sizes are set inside the tests")
  await resetMock(0, {}, { discover_cards: [card(1), card(2), card(3)] })
})

const SIZES = [
  ["a phone", { width: 375, height: 800 }],
  ["a phone on its side", { width: 800, height: 375 }],
  ["a tablet", { width: 1024, height: 768 }],
  ["a desktop", { width: 1280, height: 900 }],
] as const

async function open(browser: Browser, baseURL: string, viewport: { width: number; height: number }, touch: boolean) {
  const context = await browser.newContext({ baseURL, viewport, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  await page.goto("/discover")
  await expect(page.getByText("trip number 1").first()).toBeVisible()
  return { context, page }
}

for (const [name, viewport] of SIZES) {
  test(`${name} with a touch screen is told to swipe, and never shown arrow keys`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL!, viewport, true)
    await expect(page.getByText("swipe up for the next one").first()).toBeVisible()
    await expect(page.locator('[data-hint="keys"]').filter({ visible: true })).toHaveCount(0)
    // Nothing visible mentions a key.
    const text = await page.evaluate(() => document.body.innerText)
    expect(text).not.toMatch(/arrow keys|press ↓|enter opens/)
    await context.close()
  })

  test(`${name}-sized window with a mouse and keyboard gets the arrow-key hint, not the swipe one`, async ({ browser, baseURL }) => {
    const { context, page } = await open(browser, baseURL!, viewport, false)
    await expect(page.getByText("scroll or press ↓ for the next one").first()).toBeVisible()
    await expect(page.locator('[data-hint="swipe"]').filter({ visible: true })).toHaveCount(0)
    // And the keys do what the hint says. (Not checked in a window only 375px
    // tall, where the feed is shorter than one card; that is not this story.)
    if (viewport.height >= 700) {
      await page.keyboard.press("ArrowDown")
      await expect(page.getByText("trip number 2").first()).toBeInViewport()
    }
    await context.close()
  })
}
