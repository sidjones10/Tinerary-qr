import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 101: discover has a full-screen mode. It replaces story 68b's
 * plans / photos switch and story 93's rules for it.
 *
 * Standard discover stays the live card, plus a "full screen" button. Full
 * screen fills the viewport with the site header hidden: one plan per screen,
 * up and down between plans, sideways through the plan's cover photos and
 * then the plan card (story 87). A plan with no photo is the pink-orange
 * gradient with the place name large. ?view=full is in the address. ×, the
 * back button and escape leave, and leaving lands on the same plan.
 */

const OWNER = "abababab-abab-4bab-8bab-abababababab"
const id = (n: number) => `10110101-${String(n).padStart(4, "0")}-4000-8000-000000000000`
const IMG = "https://img.full.test"

const card = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  slug: `full-${n}-ab12`,
  title: `full plan ${n}`,
  kind: "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  location: `town ${n}, portugal`,
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "jo",
  author_username: "jo",
  author_avatar_url: null,
  steals: 2,
  saves: 4,
  saved: false,
  stop_count: 8,
  first_stops: ["beignets first", "streetcar to the garden district", "brass bands after dark"],
  ...over,
})

const photos = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `20220202-${String(n).padStart(4, "0")}-4000-8000-00000000000${i}`,
    itinerary_id: id(n),
    kind: "photo",
    url: `${IMG}/plan-${n}-photo-${i + 1}.svg`,
    position: i,
    under_review: false,
  }))

// Plan 1 has three cover photos; plan 2 has none and the longest place name we
// promise to fit; plans 3 to 5 have one photo each; 6 and 7 share a place.
const CARDS = [
  card(1, { title: "beignets and brass bands", location: "new orleans, louisiana" }),
  card(2, { title: "lisbon on a budget", location: "big bend national park, texas" }),
  card(3),
  card(4),
  card(5),
  card(6, { location: "lisbon, portugal", title: "lisbon one" }),
  card(7, { location: "lisbon, portugal", title: "lisbon two" }),
]

// What people who find the plan on discover may not see. Discover must never send it.
const SECRET_ADDRESS = "1427 secret lane"
const SECRET_NOTE = "door code is 4321"

async function seed(extra: Record<string, any[]> = {}) {
  await resetMock(
    0,
    {
      profiles: [{ id: OWNER, name: "jo", username: "jo" }],
      itineraries: CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true, location: c.location })),
      itinerary_cover_media: [...photos(1, 3), ...photos(3, 1), ...photos(4, 1), ...photos(5, 1)],
      activities: [
        { id: "30330303-0000-4000-8000-000000000001", itinerary_id: id(1), title: "beignets first", location: SECRET_ADDRESS, address: SECRET_ADDRESS, notes: SECRET_NOTE, position: 0 },
      ],
      ...extra,
    },
    { discover_cards: CARDS },
  )
}

async function servePhotos(page: Page) {
  await page.route(`${IMG}/**`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="#4a6"/></svg>`,
    }),
  )
}

const full = (page: Page) => page.locator("[data-full-screen]")
const slide = (page: Page, n: number) => page.locator(`[data-full-screen] li[data-slide][data-plan="${id(n)}"]`)
const panels = (page: Page, n: number) => slide(page, n).locator("[data-panels] > [data-panel]")
const feedTop = (page: Page) => page.locator("[data-full-screen] ul[data-feed]").evaluate((el) => el.scrollTop)
const feedHeight = (page: Page) => page.locator("[data-full-screen] ul[data-feed]").evaluate((el) => el.clientHeight)
const onScreen = async (page: Page) => Math.round((await feedTop(page)) / (await feedHeight(page)))
/** The feed has come to rest exactly on plan n (0 is the first). */
const restsOn = async (page: Page, n: number) => {
  await expect.poll(async () => Math.abs((await feedTop(page)) - n * (await feedHeight(page)))).toBeLessThan(2)
  await page.waitForTimeout(200)
}

async function openFull(page: Page, path = "/discover?view=full") {
  await page.goto(path)
  await expect(full(page)).toBeVisible()
  await expect(slide(page, 1).locator("[data-panel]").first()).toBeVisible()
  await page.waitForTimeout(300)
}

/** A finger dragging on the screen, as discover-swipe.spec.ts does it. */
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
  await page.waitForTimeout(700)
}

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-101", { recursive: true })
  await page.screenshot({ path: `test-results/story-101/${name}.png` })
}

/** Every piece of text at twice its size (a phone's largest text setting), as in header-fits.spec.ts. */
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
  await servePhotos(page)
  await seed()
})

test("a plan with 3 cover photos shows 4 panels in order: the photos, then the plan card", async ({ page }) => {
  await openFull(page)
  await expect(panels(page, 1)).toHaveCount(4)
  const kinds = await panels(page, 1).evaluateAll((els) => els.map((el) => el.getAttribute("data-panel")))
  expect(kinds).toEqual(["photo", "photo", "photo", "plan"])
  const srcs = await panels(page, 1).locator("img[data-cover]").evaluateAll((els) => els.map((el) => (el as HTMLImageElement).getAttribute("src")))
  expect(srcs).toEqual([1, 2, 3].map((i) => `${IMG}/plan-1-photo-${i}.svg`))
  // The last dot is a different shape, so the plan card is known to be there.
  const dots = slide(page, 1).locator("[data-panel]").first().locator("[data-dot]")
  await expect(dots).toHaveCount(4)
  await expect(dots.last()).toHaveAttribute("data-dot", "plan")
  // On every panel: made by, title, place and length, steal this trip, save, more.
  for (const panel of await panels(page, 1).all()) {
    await expect(panel).toContainText("made by jo")
    await expect(panel).toContainText("beignets and brass bands")
    await expect(panel).toContainText("new orleans")
    await expect(panel).toContainText("4 days")
    await expect(panel.getByRole("link", { name: "steal this trip" })).toHaveCount(1)
    await expect(panel.getByRole("button", { name: /^save/ })).toHaveCount(1)
    await expect(panel.getByRole("button", { name: "more", exact: true })).toHaveCount(1)
  }
  // Photo panels carry the gradient "steal" button.
  await expect(panels(page, 1).first().getByRole("link", { name: "steal this trip" })).toHaveClass(/bg-brand/)
  // The site header is hidden, and nothing behind full screen scrolls.
  await expect(page.locator("header").first()).toBeHidden()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden")
  await shot(page, `photo-${test.info().project.name}`)
})

test("a plan with no cover photo is the gradient panel, with the place large and the first three stops", async ({ page }) => {
  await openFull(page)
  await page.keyboard.press("ArrowDown")
  await restsOn(page, 1)
  await expect(panels(page, 2)).toHaveCount(1)
  const panel = panels(page, 2).first()
  await expect(panel).toHaveAttribute("data-panel", "gradient")
  await expect(panel).toHaveClass(/bg-brand/)
  const place = panel.locator("[data-place-big]")
  await expect(place).toHaveText("big bend national park")
  // Shrinks to fit: two lines at most and nothing cut off sideways.
  const fit = await place.evaluate((el) => {
    const lh = parseFloat(getComputedStyle(el).lineHeight)
    return { lines: Math.round(el.getBoundingClientRect().height / lh), overflow: el.scrollWidth - el.clientWidth }
  })
  expect(fit.lines).toBeLessThanOrEqual(2)
  expect(fit.overflow).toBeLessThanOrEqual(1)
  await expect(panel).toContainText("lisbon on a budget")
  await expect(panel).toContainText("4 days")
  for (const stop of ["beignets first", "streetcar to the garden district", "brass bands after dark"]) await expect(panel).toContainText(stop)
  // On a gradient screen "steal this trip" is the dark button.
  await expect(panel.getByRole("link", { name: "steal this trip" })).toHaveClass(/bg-brand-ink/)
  await shot(page, `gradient-${test.info().project.name}`)
})

test.describe("on a phone", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) > 500, "touch only")
  test.use({ hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" })

  test("pulling down on the third plan goes to the second, not out", async ({ page }) => {
    await openFull(page)
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowDown")
    await restsOn(page, 2)
    await drag(page, { x: 180, y: 250 }, { x: 180, y: 650 })
    await expect(full(page)).toBeVisible()
    await expect.poll(() => onScreen(page)).toBe(1)
    expect(new URL(page.url()).searchParams.get("view")).toBe("full")
  })

  test("pulling down on the first plan leaves, back on the same plan", async ({ page }) => {
    await openFull(page)
    await drag(page, { x: 180, y: 250 }, { x: 180, y: 650 })
    await expect(full(page)).toHaveCount(0)
    expect(new URL(page.url()).searchParams.get("view")).toBeNull()
  })

  test("dragging the handle leaves from any plan, and the standard feed is on that plan", async ({ page }) => {
    await openFull(page)
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowDown")
    await restsOn(page, 2)
    const handle = page.getByRole("button", { name: /pull down to leave full screen/ })
    const box = (await handle.boundingBox())!
    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: box.x + box.width / 2, y: box.y + 300 })
    await expect(full(page)).toHaveCount(0)
    await expect(page.locator(`ul[data-feed] li[data-slide][data-plan="${id(3)}"] [data-card-id]`)).toBeInViewport()
  })

  test("tapping a card's cover photo opens full screen on that plan", async ({ page }) => {
    await page.goto("/discover")
    await expect(page.locator("ul[data-feed] li[data-slide]").first()).toBeVisible()
    await page.locator(`[data-card-id="${id(1)}"]`).getByRole("button", { name: "open in full screen" }).click()
    await expect(full(page)).toBeVisible()
    expect(new URL(page.url()).searchParams.get("view")).toBe("full")
  })

  test("the swipe hint shows once, ever", async ({ page }) => {
    // A first-time visitor: the hint has never been seen (only on the first load).
    await page.addInitScript(() => {
      if (sessionStorage.getItem("first-load")) return
      sessionStorage.setItem("first-load", "1")
      localStorage.removeItem("discover_full_hint_seen")
    })
    await openFull(page)
    const hint = page.getByRole("dialog", { name: "you’re in full screen" })
    await expect(hint).toBeVisible()
    await expect(hint).toContainText("swipe up or down")
    await expect(hint).not.toContainText("steal this trip")
    await shot(page, "hint-touch")
    await hint.getByRole("button", { name: "got it" }).click()
    await page.reload()
    await expect(full(page)).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByRole("dialog", { name: "you’re in full screen" })).toHaveCount(0)
  })
})

test("the page source of a full-screen panel has no address or note text for a visitor", async ({ page }) => {
  await openFull(page)
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight")
  await page.waitForTimeout(500)
  const html = await page.content()
  expect(html).toContain("beignets first")
  expect(html).not.toContain(SECRET_ADDRESS)
  expect(html).not.toContain(SECRET_NOTE)
})

test("standard discover keeps its card, adds a full screen button, and has no plans / photos switch", async ({ page }) => {
  await page.goto("/discover")
  await expect(page.locator("ul[data-feed] li[data-slide]").first()).toBeVisible()
  await expect(page.getByRole("group", { name: "discover view" })).toHaveCount(0)
  await expect(page.locator("[data-media-card]")).toHaveCount(0)
  const button = page.getByRole("button", { name: "full screen" })
  await expect(button).toBeVisible()
  // Still there after scrolling down the feed.
  await page.locator("ul[data-feed]").evaluate((el) => el.scrollTo({ top: el.clientHeight * 2 }))
  await page.waitForTimeout(400)
  await expect(button).toBeInViewport()
  await button.click()
  await expect(full(page)).toBeVisible()
  expect(new URL(page.url()).searchParams.get("view")).toBe("full")
  // It opens on the plan that was on screen.
  await expect.poll(() => onScreen(page)).toBe(2)
})

test("×, escape and back all leave; leaving returns to the same plan; a refresh keeps full screen", async ({ page }) => {
  await page.goto("/discover")
  await expect(page.locator("ul[data-feed] li[data-slide]").first()).toBeVisible()
  await page.getByRole("button", { name: "full screen" }).click()
  await expect(full(page)).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await expect.poll(() => onScreen(page)).toBe(1)
  await page.reload()
  await expect(full(page)).toBeVisible()

  await page.keyboard.press("Escape")
  await expect(full(page)).toHaveCount(0)

  await page.getByRole("button", { name: "full screen" }).click()
  await expect(full(page)).toBeVisible()
  await page.getByRole("button", { name: "leave full screen", exact: true }).first().click()
  await expect(full(page)).toHaveCount(0)

  await page.getByRole("button", { name: "full screen" }).click()
  await expect(full(page)).toBeVisible()
  await page.goBack()
  await expect(full(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/discover$/)
})

test("the last choice is remembered: full screen comes back on the next visit", async ({ page }) => {
  await page.goto("/discover")
  await page.getByRole("button", { name: "full screen" }).click()
  await expect(full(page)).toBeVisible()
  await page.goto("/discover")
  await expect(full(page)).toBeVisible()
  await expect(page).toHaveURL(/view=full/)
  await page.keyboard.press("Escape")
  await expect(full(page)).toHaveCount(0)
  await page.goto("/discover")
  await page.waitForTimeout(500)
  await expect(full(page)).toHaveCount(0)
})

test("signed in, the choice is kept on the account", async ({ page, context, baseURL }) => {
  await seed({ profiles: [{ id: OWNER, name: "jo", username: "jo" }, { id: USER_ID, name: "Tess", username: "tess_t" }] })
  await signIn(context, baseURL!)
  await page.goto("/discover")
  await page.getByRole("button", { name: "full screen" }).click()
  await expect(full(page)).toBeVisible()
  await expect
    .poll(async () => (await mock()).tables.user_preferences?.find((r: any) => r.user_id === USER_ID)?.discover_view)
    .toBe("full")
})

test("place mode inside full screen: tap the place, chip with the only ×, exit, the end card", async ({ page }) => {
  await openFull(page)
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await expect.poll(() => onScreen(page)).toBe(5)
  await slide(page, 6).getByRole("button", { name: /^lisbon/ }).first().click()
  const chip = page.getByRole("region", { name: "plans for lisbon" })
  await expect(chip).toContainText("lisbon · 2 plans")
  await expect(full(page)).toBeVisible()
  // The only × is the chip's; the corner reads "exit".
  await expect(full(page).getByRole("button", { name: /^leave lisbon/ })).toHaveCount(1)
  const exit = full(page).getByRole("button", { name: "exit" })
  await expect(exit).toBeVisible()
  await expect(full(page).getByRole("button", { name: "leave full screen", exact: true })).toHaveCount(0)
  await restsOn(page, 0)
  await shot(page, `place-${test.info().project.name}`)
  // To the end card.
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await expect(full(page).getByRole("heading", { name: "that’s every lisbon plan" })).toBeVisible()
  await expect(full(page).getByRole("link", { name: "start one" })).toBeVisible()
  // The chip's × leaves the place and stays in full screen.
  await chip.getByRole("button", { name: /^leave lisbon/ }).click()
  await expect(chip).toHaveCount(0)
  await expect(full(page)).toBeVisible()
  // In the place again, "exit" leaves full screen.
  await slide(page, 6).getByRole("button", { name: /^lisbon/ }).first().click()
  await full(page).getByRole("button", { name: "exit" }).click()
  await expect(full(page)).toHaveCount(0)
})

test("the plan card panel offers more plans for its place", async ({ page }) => {
  await openFull(page)
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown")
  await expect.poll(() => onScreen(page)).toBe(5)
  await page.keyboard.press("ArrowRight")
  await expect(slide(page, 6).getByRole("button", { name: /more lisbon plans/ })).toBeVisible()
})

test("the more menu holds report and copy link", async ({ page }) => {
  await openFull(page)
  await panels(page, 1).first().getByRole("button", { name: "more", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: /report/ })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: /copy link/ })).toBeVisible()
})

test.describe("with a keyboard", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1000, "desktop only")

  test("desktop: a phone-shaped column, four labelled buttons and leave full screen · esc; arrow keys move", async ({ page }) => {
    await openFull(page)
    const column = page.locator("[data-full-column]")
    const box = (await column.boundingBox())!
    expect(box.width).toBeLessThan(500)
    expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(4)
    for (const name of ["previous photo", "next photo", "previous plan", "next plan"]) await expect(page.getByRole("button", { name })).toBeVisible()
    await expect(page.getByRole("button", { name: "leave full screen", exact: true })).toContainText("esc")
    await page.getByRole("button", { name: "next photo" }).click()
    await expect.poll(() => slide(page, 1).locator("[data-panels]").evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(1)
    await page.keyboard.press("ArrowRight")
    await expect.poll(() => slide(page, 1).locator("[data-panels]").evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(2)
    await page.getByRole("button", { name: "next plan" }).click()
    await expect.poll(() => onScreen(page)).toBe(1)
    await page.keyboard.press("ArrowUp")
    await expect.poll(() => onScreen(page)).toBe(0)
    // No single-letter shortcuts: "s" does nothing.
    await page.keyboard.press("s")
    await page.waitForTimeout(300)
    expect(page.url()).not.toContain("/steal")
    await shot(page, "desktop")
  })

  test("the key hint shows once and has no s to steal", async ({ page }) => {
    // A first-time visitor: the hint has never been seen (only on the first load).
    await page.addInitScript(() => {
      if (sessionStorage.getItem("first-load")) return
      sessionStorage.setItem("first-load", "1")
      localStorage.removeItem("discover_full_hint_seen")
    })
    await openFull(page)
    const hint = page.getByRole("dialog", { name: "you’re in full screen" })
    await expect(hint).toBeVisible()
    await expect(hint).toContainText("previous or next plan")
    await expect(hint).toContainText("leave full screen")
    await expect(hint).not.toContainText("steal this trip")
    await shot(page, "hint-keys")
  })
})

test("largest text: nothing is cut off on a photo panel or the gradient panel", async ({ page }) => {
  await openFull(page)
  await largestText(page)
  await page.waitForTimeout(300)
  await shot(page, `largest-text-photo-${test.info().project.name}`)
  // The words can scroll over the photo; the steal button can always be reached.
  const steal = panels(page, 1).first().getByRole("link", { name: "steal this trip" })
  await steal.scrollIntoViewIfNeeded()
  await expect(steal).toBeInViewport()
  // "steal this trip" keeps its words: save and more wrap under it instead.
  expect(await steal.locator("span").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.keyboard.press("ArrowDown")
  await restsOn(page, 1)
  const place = panels(page, 2).first().locator("[data-place-big]")
  const overflow = await place.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await shot(page, `largest-text-gradient-${test.info().project.name}`)
})

test("reduced motion: moving between plans is instant", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFull(page)
  await page.keyboard.press("ArrowDown")
  // No animation: the feed is on the next plan straight away.
  expect(await onScreen(page)).toBe(1)
})
