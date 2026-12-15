import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { bringCard, mock, resetMock, signIn } from "./helpers"

/**
 * Story 107: swipe left on a discover card for its place, then its plan.
 *
 * Standard view: the first swipe left enters the card's place (as "more
 * [place] plans" does), the second opens the plan. Full screen: the plan's
 * photos, its plan card, the place (opening on the same plan's plan card),
 * then the plan. A place with no other plans has no place step. Swipe right,
 * ← and the back button undo each step. A vertical scroll that drifts
 * sideways changes nothing.
 */

const OWNER = "abababab-abab-4bab-8bab-abababab0107"
const id = (n: number) => `10710101-${String(n).padStart(4, "0")}-4000-8000-000000000000`
const IMG = "https://img.swipe.test"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

const card = (n: number, title: string, location: string) => ({
  id: id(n),
  slug: `swipe-${n}-ab12`,
  title,
  kind: "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  location,
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "jo",
  author_username: "jo",
  author_avatar_url: null,
  steals: 0,
  saves: 0,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})

// Lisbon has three plans (the first with two cover photos); marfa has one.
const CARDS = [
  card(1, "lisbon one", "lisbon, portugal"),
  card(2, "marfa alone", "marfa, texas"),
  card(3, "lisbon two", "lisbon, portugal"),
  card(4, "lisbon three", "lisbon, portugal"),
  card(5, "porto", "porto, portugal"),
]
const photos = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `20720202-${String(n).padStart(4, "0")}-4000-8000-00000000000${i}`,
    itinerary_id: id(n),
    kind: "photo",
    url: `${IMG}/plan-${n}-photo-${i + 1}.svg`,
    position: i,
    under_review: false,
  }))

async function seed() {
  await resetMock(
    0,
    {
      profiles: [{ id: OWNER, name: "jo", username: "jo" }],
      itineraries: CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true, location: c.location })),
      itinerary_cover_media: [...photos(1, 2)],
    },
    { discover_cards: CARDS, log_discover_event: null, discover_card_origins: [] },
  )
}

const chip = (page: Page) => page.getByRole("region", { name: /plans for/ })
const feedTitles = (page: Page) => page.locator("li[data-slide][data-title]").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.title ?? ""))
const full = (page: Page) => page.locator("[data-full-screen]")
const fullSlide = (page: Page, n: number) => page.locator(`[data-full-screen] li[data-slide][data-plan="${id(n)}"]`)
/** Which panel of plan n is on screen in full screen: "photo", "plan" or "gradient", and its number. */
const panelOnScreen = (page: Page, n: number) =>
  fullSlide(page, n)
    .locator("[data-panels]")
    .evaluate((el) => {
      const all = [...el.querySelectorAll<HTMLElement>(":scope > [data-panel]")]
      const at = Math.min(all.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)))
      return `${all[at]?.dataset.panel} ${at + 1}`
    })

/** A finger dragging on the screen (CDP touch events, as discover-swipe.spec.ts does it). */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page)
  const point = (p: { x: number; y: number }) => [{ x: p.x, y: p.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }]
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from) })
  for (let i = 1; i <= 8; i++) {
    const p = { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(p) })
    await page.waitForTimeout(16)
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await page.waitForTimeout(800)
}
// Story 88: start touches above y≈680 in the headless window.
const swipeLeft = (page: Page, y = 420) => drag(page, { x: 300, y }, { x: 80, y: y + 6 })
const swipeRight = (page: Page, y = 420) => drag(page, { x: 80, y }, { x: 300, y: y + 6 })

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-107", { recursive: true })
  await page.screenshot({ path: `test-results/story-107/${name}.png` })
}

const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })

async function openStandard(page: Page) {
  await page.goto("/discover")
  await expect(page.locator(`[data-card-id="${id(1)}"]`)).toBeVisible()
  await page.waitForTimeout(300)
}

async function openFull(page: Page) {
  await page.goto("/discover?view=full")
  await expect(fullSlide(page, 1).locator("[data-panel]").first()).toBeVisible()
  await page.waitForTimeout(300)
}

async function sources(): Promise<Array<{ type: string; source: string | null }>> {
  const state = await mock()
  return state.log
    .filter((l) => l.table === "log_discover_event" && ["place_mode_entered", "card_opened"].includes(l.body?.p_event_type))
    .map((l) => ({ type: l.body.p_event_type, source: l.body.p_source ?? null }))
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("discover_full_hint_seen", "1")
    localStorage.setItem("discover_swipe_hint_seen", "1")
  })
  await page.route(`${IMG}/**`, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="#4a6"/></svg>` }),
  )
  await seed()
})

test.describe("on a phone", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) > 500, "touch only")
  test.use({ hasTouch: true, isMobile: true, userAgent: IPHONE })

  test("standard, a place with 3 plans: two left swipes end on the plan page; two right swipes return to the same card", async ({ page }) => {
    await openStandard(page)
    await swipeLeft(page)
    await expect(chip(page)).toContainText("lisbon · 3 plans")
    await shot(page, "standard-place-phone")
    expect(await feedTitles(page)).toEqual(["lisbon one", "lisbon two", "lisbon three"])
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
    // The plan's page: a swipe right goes back to place mode…
    await page.waitForTimeout(500)
    await swipeRight(page, 300)
    await expect(page).toHaveURL(/\/discover\?place=lisbon/)
    await expect(chip(page)).toBeVisible()
    await expect(page.locator(`[data-card-id="${id(1)}"]`)).toBeInViewport()
    // …and one more returns to the full feed on the same card.
    await swipeRight(page)
    await expect(chip(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/discover$/)
    expect(await feedTitles(page)).toEqual(CARDS.map((c) => c.title))
    await expect(page.locator(`[data-card-id="${id(1)}"]`)).toBeInViewport()
    expect(await sources()).toEqual(expect.arrayContaining([{ type: "place_mode_entered", source: "swipe" }, { type: "card_opened", source: "swipe" }]))
  })

  test("standard, a place with 1 plan: the first swipe left opens the plan", async ({ page }) => {
    await openStandard(page)
    await bringCard(page, id(2))
    await page.waitForTimeout(400)
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-2-ab12$/)
  })

  test("a vertical scroll that drifts sideways changes nothing", async ({ page }) => {
    await openStandard(page)
    await drag(page, { x: 250, y: 600 }, { x: 170, y: 250 })
    await expect(chip(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/discover$/)
    // A swipe that starts at the screen's edge belongs to the phone.
    await bringCard(page, id(1))
    await drag(page, { x: 365, y: 420 }, { x: 120, y: 424 })
    await expect(chip(page)).toHaveCount(0)
  })

  test("the browser back button undoes each step", async ({ page }) => {
    await openStandard(page)
    await swipeLeft(page)
    await expect(chip(page)).toBeVisible()
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
    await page.goBack()
    await expect(chip(page)).toBeVisible()
    await page.goBack()
    await expect(chip(page)).toHaveCount(0)
    await expect(page.locator(`[data-card-id="${id(1)}"]`)).toBeInViewport()
  })

  test("full screen, a plan with 2 photos in a place with 3 plans: photo, photo, plan card, place mode, plan page", async ({ page }) => {
    await openFull(page)
    expect(await panelOnScreen(page, 1)).toBe("photo 1")
    // The dots: two photos, the plan card, then a small pin for the place.
    await expect(fullSlide(page, 1).locator("[data-panel='photo']").first().locator("[data-dot]")).toHaveCount(4)
    await expect(fullSlide(page, 1).locator("[data-panel='photo']").first().locator("[data-dot='place']")).toHaveCount(1)
    await swipeLeft(page)
    await expect.poll(() => panelOnScreen(page, 1)).toBe("photo 2")
    await swipeLeft(page)
    await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
    await swipeLeft(page)
    await expect(chip(page)).toContainText("lisbon · 3 plans")
    await expect(full(page)).toBeVisible()
    // The same plan, already on its plan card. No pin in place mode.
    await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
    await expect(fullSlide(page, 1).locator("[data-dot='place']")).toHaveCount(0)
    await shot(page, "full-place-phone")
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
    // Back: place mode, on the plan card; right: out of the place, still on the plan card; right: photo 2.
    await page.goBack()
    await expect(chip(page)).toBeVisible()
    await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
    await swipeRight(page)
    await expect(chip(page)).toHaveCount(0)
    await expect(full(page)).toBeVisible()
    await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
    await swipeRight(page)
    await expect.poll(() => panelOnScreen(page, 1)).toBe("photo 2")
  })

  test("full screen, a place with 1 plan: plan card, then open", async ({ page }) => {
    await openFull(page)
    await page.keyboard.press("ArrowDown")
    await expect(fullSlide(page, 2).locator("[data-panel]").first()).toBeInViewport()
    await page.waitForTimeout(500)
    await expect(fullSlide(page, 2).locator("[data-dot='place']")).toHaveCount(0)
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-2-ab12$/)
  })

  test("signed in, at the largest text: the swipes work the same, nothing is cut off", async ({ page, context, baseURL }) => {
    await signIn(context, baseURL!)
    await openFull(page)
    await largestText(page)
    await shot(page, "full-largest-text-phone")
    await swipeLeft(page)
    await swipeLeft(page)
    await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
    await shot(page, "full-plan-card-largest-text-phone")
    await swipeLeft(page)
    await expect(chip(page)).toBeVisible()
    await swipeLeft(page)
    await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
  })

  test("the first time, a hint on the first card whose place has more plans", async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem("first-load")) return
      sessionStorage.setItem("first-load", "1")
      localStorage.removeItem("discover_swipe_hint_seen")
    })
    await openStandard(page)
    const hint = page.getByText("swipe left for more lisbon")
    await expect(hint).toBeVisible()
    await shot(page, "hint-phone")
    await largestText(page)
    await shot(page, "hint-largest-text-phone")
    await page.reload()
    await expect(page.locator(`[data-card-id="${id(1)}"]`)).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByText("swipe left for more lisbon")).toHaveCount(0)
  })
})

test("desktop keys: → twice opens the plan, ← leaves the place; full screen → walks photos, plan card, place, plan", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard")
  await openStandard(page)
  await page.keyboard.press("ArrowRight")
  await expect(chip(page)).toContainText("lisbon · 3 plans")
  await page.keyboard.press("ArrowLeft")
  await expect(chip(page)).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  await expect(chip(page)).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
  expect(await sources()).toEqual(expect.arrayContaining([{ type: "place_mode_entered", source: "key" }]))

  await openFull(page)
  await page.keyboard.press("ArrowRight")
  await expect.poll(() => panelOnScreen(page, 1)).toBe("photo 2")
  await page.keyboard.press("ArrowRight")
  await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
  // The on-screen arrow names the next step.
  await expect(page.getByRole("button", { name: "more lisbon plans", exact: true })).toBeVisible()
  await shot(page, "full-plan-card-desktop")
  await page.getByRole("button", { name: "more lisbon plans", exact: true }).click()
  await expect(chip(page)).toBeVisible()
  await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
  await expect(page.getByRole("button", { name: "open the plan", exact: true })).toBeVisible()
  await page.keyboard.press("ArrowLeft")
  await expect(chip(page)).toHaveCount(0)
  await expect.poll(() => panelOnScreen(page, 1)).toBe("plan 3")
  await page.keyboard.press("ArrowRight")
  await expect(chip(page)).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await expect(page).toHaveURL(/\/p\/swipe-1-ab12$/)
})

test("the buttons stay: \"more lisbon plans\" still enters place mode and is counted as a button", async ({ page }) => {
  await openStandard(page)
  await page.locator(`[data-card-id="${id(1)}"]`).getByRole("button", { name: /more lisbon plans/ }).click()
  await expect(chip(page)).toBeVisible()
  await expect.poll(sources).toEqual(expect.arrayContaining([{ type: "place_mode_entered", source: "button" }]))
  await shot(page, `standard-place-${test.info().project.name}`)
})
