import { expect, test, type Page } from "@playwright/test"
import { bringCard, mock, resetMock, signIn } from "./helpers"

/**
 * Story 67: the discover loop. Swipe in, then scroll the same place.
 *
 * The everything feed scrolls through plans from every place. Going into a
 * plan that has a place ("more amsterdam plans", a sideways swipe, or →)
 * turns scrolling into that place only, with a chip pinned at the top. Any of
 * the chip's ×, back, escape, or a swipe back the other way returns to the
 * everything feed at the card they left. The state is in the link.
 */

const AUTHOR = "99999999-9999-4999-8999-999999999999"
let n = 0
function row(title: string, location: string | null, extra: Record<string, unknown> = {}) {
  n += 1
  const id = `${String(n).padStart(8, "0")}-0000-4000-8000-000000000067`
  return {
    id,
    slug: `${title.replace(/\W+/g, "-")}-ab12`,
    title,
    kind: "trip",
    start_date: "2027-05-02",
    end_date: "2027-05-05",
    date_tbd: false,
    location,
    share_precise_location: true,
    image_url: null,
    author_id: AUTHOR,
    author_name: "maya",
    author_username: "maya",
    author_avatar_url: null,
    steals: 0,
    saves: 0,
    saved: false,
    stop_count: 3,
    first_stops: ["one", "two", "three"],
    ...extra,
  }
}

// The ranked order discover_cards gives: places mixed together.
const ams1 = row("4 days in amsterdam", "Amsterdam")
const lisbon = row("lisbon on a budget", "Lisbon, Portugal")
const ams2 = row("amsterdam with my mom", "amsterdam, netherlands")
const nyc1 = row("3 days in nyc", "nyc")
const ams3 = row("48 hours, bikes only", "Amsterdam")
const nyc2 = row("new york in winter", "New York City")
const marfa = row("marfa, three days of nothing", "Marfa, TX")
const original = row("the original crawl", "Lisbon, Portugal")
const ALL = [ams1, lisbon, ams2, nyc1, ams3, nyc2, marfa]

async function seed(extraRpc: Record<string, unknown> = {}) {
  await resetMock(0, {}, { discover_cards: ALL, log_discover_event: null, discover_card_origins: [], ...extraRpc })
}

const chip = (page: Page) => page.getByRole("region", { name: /plans for/ })
const feedTitles = (page: Page) =>
  // Every plan in the feed has a slot; only the ones near the screen are drawn (story 88).
  page.locator("li[data-slide][data-title]").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.title ?? ""))

async function openDiscover(page: Page, path = "/discover") {
  await page.goto(path)
  await expect(page.locator("li[data-slide]").first()).toBeVisible()
}

test.beforeEach(async () => {
  await seed()
})

test("\"more amsterdam plans\" enters place mode: only amsterdam, the entered plan first, a chip with the count", async ({ page }) => {
  await openDiscover(page)
  expect(await feedTitles(page)).toEqual(ALL.map((c) => c.title))

  await page.getByRole("button", { name: /more amsterdam plans/i }).first().click()
  await expect(page).toHaveURL(/\/discover\?place=amsterdam&from=/)
  await expect(chip(page)).toContainText("Amsterdam · 3 plans")
  // The header with home and menu stays.
  await expect(page.getByRole("banner")).toBeVisible()
  expect(await feedTitles(page)).toEqual([ams1.title, ams2.title, ams3.title])
  // The end of the place: an end card that says so.
  await expect(page.getByRole("heading", { name: "that’s every Amsterdam plan" })).toBeAttached()
  await expect(page.getByText("you’ve seen all 3. think yours would be better?")).toBeAttached()
  await expect(page.getByRole("link", { name: "start one" })).toBeAttached()
  await expect(page.locator("ul[data-feed]").getByRole("button", { name: "back to everything", exact: true })).toBeAttached()
})

test("entering from a plan further down puts that plan first and never shows it again", async ({ page }) => {
  await openDiscover(page)
  await page.locator(`[data-card-id="${ams2.id}"]`).getByRole("button", { name: /more amsterdam plans/i }).click()
  // Read the feed once place mode has taken over, not in the moment before the route changes.
  await expect(chip(page)).toBeVisible()
  await expect.poll(() => feedTitles(page)).toEqual([ams2.title, ams1.title, ams3.title])
})

test("nyc and new york city land together", async ({ page }) => {
  await openDiscover(page)
  await bringCard(page, nyc1.id)
  await page.locator(`[data-card-id="${nyc1.id}"]`).getByRole("button", { name: /more nyc plans/i }).click()
  await expect(page).toHaveURL(/place=new-york/)
  expect(await feedTitles(page)).toEqual([nyc1.title, nyc2.title])
})

test("a place with one plan says so and does not enter place mode", async ({ page }) => {
  await openDiscover(page)
  await bringCard(page, marfa.id)
  const card = page.locator(`[data-card-id="${marfa.id}"]`)
  await expect(card.getByText("the only Marfa plan so far")).toBeAttached()
  await expect(card.getByRole("button", { name: /more marfa plans/i })).toHaveCount(0)
})

test("the chip's × returns to the everything feed at the card they left", async ({ page }) => {
  await openDiscover(page)
  await page.locator(`[data-card-id="${ams2.id}"]`).getByRole("button", { name: /more amsterdam plans/i }).click()
  await expect(chip(page)).toBeVisible()
  await page.getByRole("button", { name: "leave Amsterdam, back to everything" }).click()
  await expect(page).toHaveURL(/\/discover$/)
  await expect(chip(page)).toHaveCount(0)
  await expect.poll(() => feedTitles(page)).toEqual(ALL.map((c) => c.title))
  await expect(page.locator(`[data-card-id="${ams2.id}"]`)).toBeInViewport()
})

test("the back button leaves place mode, and entering pushed only one history entry", async ({ page }) => {
  await openDiscover(page)
  await page.locator(`[data-card-id="${ams2.id}"]`).getByRole("button", { name: /more amsterdam plans/i }).click()
  await expect(chip(page)).toBeVisible()
  // Scroll through the place: no new history entries.
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.goBack()
  await expect(page).toHaveURL(/\/discover$/)
  await expect(chip(page)).toHaveCount(0)
  await expect(page.locator(`[data-card-id="${ams2.id}"]`)).toBeInViewport()
})

test("escape leaves place mode; → enters it from the current card", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard")
  await openDiscover(page)
  await page.keyboard.press("ArrowRight")
  await expect(chip(page)).toContainText("Amsterdam · 3 plans")
  await page.keyboard.press("ArrowDown")
  await expect(page.locator(`[data-card-id="${ams2.id}"]`)).toBeInViewport()
  await page.keyboard.press("Escape")
  await expect(chip(page)).toHaveCount(0)
  await expect(page.locator(`[data-card-id="${ams1.id}"]`)).toBeInViewport()
})

test("on-screen buttons move between plans and in and out, for desktop", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop buttons")
  await openDiscover(page)
  await page.getByRole("button", { name: "next plan" }).click()
  await expect(page.locator(`[data-card-id="${lisbon.id}"]`)).toBeInViewport()
  await page.getByRole("button", { name: "previous plan" }).click()
  await expect(page.locator(`[data-card-id="${ams1.id}"]`)).toBeInViewport()
  await page.getByRole("button", { name: "into this plan’s place" }).click()
  await expect(chip(page)).toBeVisible()
  await page.getByRole("button", { name: "back to everything", exact: true }).first().click()
  await expect(chip(page)).toHaveCount(0)
})

test("a refresh and a shared link stay in place mode", async ({ page }) => {
  // The place is named as the owner of the plan entered from typed it.
  await openDiscover(page, `/discover?place=amsterdam&from=${ams2.id}`)
  await expect(chip(page)).toContainText("amsterdam · 3 plans")
  expect(await feedTitles(page)).toEqual([ams2.title, ams1.title, ams3.title])
  await page.reload()
  await expect(chip(page)).toContainText("amsterdam · 3 plans")
  // A link with only the place still works.
  await openDiscover(page, `/discover?place=new-york`)
  expect(await feedTitles(page)).toEqual([nyc1.title, nyc2.title])
  await page.getByRole("button", { name: "leave nyc, back to everything" }).click()
  await expect.poll(() => feedTitles(page)).toEqual(ALL.map((c) => c.title))
})

test("a sideways swipe enters place mode and a swipe back leaves it", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "phone", "touch")
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await openDiscover(page)
  const swipe = async (dx: number) => {
    const box = (await page.locator(`[data-card-id="${ams1.id}"]`).boundingBox())!
    const y = box.y + box.height / 2
    const x0 = box.x + box.width / 2 - dx / 2
    await page.locator("ul[data-feed]").dispatchEvent("touchstart", { touches: [{ identifier: 1, clientX: x0, clientY: y }], changedTouches: [{ identifier: 1, clientX: x0, clientY: y }] })
    await page.locator("ul[data-feed]").dispatchEvent("touchend", { touches: [], changedTouches: [{ identifier: 1, clientX: x0 + dx, clientY: y + 4 }] })
  }
  await swipe(-160)
  await expect(chip(page)).toContainText("Amsterdam · 3 plans")
  await swipe(160)
  await expect(chip(page)).toHaveCount(0)
  await context.close()
})

test("a stolen copy's plan shows \"see the original\"", async ({ page }) => {
  await seed({ discover_card_origins: [{ id: lisbon.id, original_id: original.id, original_slug: original.slug }] })
  await openDiscover(page)
  const link = page.locator(`[data-card-id="${lisbon.id}"]`).getByRole("link", { name: "see the original" })
  await expect(link).toHaveAttribute("href", `/p/${original.slug}`)
})

test("entering place mode is measured, with the place", async ({ page }) => {
  await openDiscover(page)
  await page.getByRole("button", { name: /more amsterdam plans/i }).first().click()
  await expect(chip(page)).toBeVisible()
  await expect
    .poll(async () => (await mock()).log.filter((e: any) => e.table === "log_discover_event").map((e: any) => e.body.p_event_type))
    .toContain("place_mode_entered")
  const entered = (await mock()).log.find((e: any) => e.table === "log_discover_event" && e.body.p_event_type === "place_mode_entered")
  expect(entered?.body).toMatchObject({ p_itinerary_id: ams1.id, p_place_key: "amsterdam" })
})

/** Every piece of text at twice its size, lines spaced to match (a phone's largest text setting). */
async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = els.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    els.forEach((el, i) => {
      const [size, line] = sizes[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
}

test("place mode works at the largest text size", async ({ page }) => {
  await openDiscover(page)
  await doubleAllText(page)
  // "more amsterdam plans" is still reachable inside the card.
  const more = page.getByRole("button", { name: /more amsterdam plans/i }).first()
  await more.scrollIntoViewIfNeeded()
  await more.click()
  await expect(chip(page)).toBeVisible()
  await doubleAllText(page)
  // The chip's × is reachable: at this size the page itself scrolls, and the
  // chip sits just above the feed (story 88 took the title band off phones).
  await page.getByRole("button", { name: "leave Amsterdam, back to everything" }).scrollIntoViewIfNeeded()
  await expect(page.getByRole("button", { name: "leave Amsterdam, back to everything" })).toBeInViewport()
  await page.getByRole("button", { name: "leave Amsterdam, back to everything" }).click()
  await expect(chip(page)).toHaveCount(0)
})

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("place mode works the same, and a steal inside it is measured with the place", async ({ page }) => {
    await seed({ steal_itinerary: "abababab-0000-4000-8000-000000000067" })
    await openDiscover(page)
    await page.locator(`[data-card-id="${ams2.id}"]`).getByRole("button", { name: /more amsterdam plans/i }).click()
    await expect(chip(page)).toBeVisible()
    expect(await feedTitles(page)).toEqual([ams2.title, ams1.title, ams3.title])
    await page.locator(`[data-card-id="${ams2.id}"]`).getByRole("link", { name: "steal this trip" }).click()
    await expect
      .poll(async () => (await mock()).log.find((e: any) => e.table === "log_discover_event" && e.body.p_event_type === "discover_steal")?.body)
      .toMatchObject({ p_itinerary_id: ams2.id, p_place_key: "amsterdam" })
  })

  test("a steal from the everything feed is measured without a place", async ({ page }) => {
    await seed({ steal_itinerary: "abababab-0000-4000-8000-000000000067" })
    await openDiscover(page)
    await page.locator(`[data-card-id="${lisbon.id}"]`).getByRole("link", { name: "steal this trip" }).click()
    await expect
      .poll(async () => (await mock()).log.find((e: any) => e.table === "log_discover_event" && e.body.p_event_type === "discover_steal")?.body)
      .toMatchObject({ p_itinerary_id: lisbon.id, p_place_key: null })
  })
})

test.describe("with cover photos (story 66)", () => {
  const photo = (i: number) => ({
    id: `6767676${i}-0000-4000-8000-000000000067`,
    itinerary_id: ams1.id,
    kind: "photo",
    url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#${i ? "fff" : "222"}"/></svg>`)}`,
    position: i,
    under_review: false,
  })

  test.beforeEach(async () => {
    await resetMock(
      0,
      // Story 93: photos view needs a share of plans with photos; the setting says always.
      { itinerary_cover_media: [photo(0), photo(1)], site_content: [{ key: "discover.photos_switch_min_percent", title: "x", body: "0" }] },
      { discover_cards: ALL, log_discover_event: null, discover_card_origins: [] },
    )
  })

  test("the first card with photos teaches the two directions, once", async ({ page }) => {
    await openDiscover(page, "/discover?view=photos") // story 68b: media cards are the "photos" view
    const hint = page.getByRole("dialog", { name: "two ways to move" })
    await expect(hint).toBeVisible()
    await expect(hint).toContainText("you’ll only see this once.")
    await hint.getByRole("button", { name: "got it" }).click()
    await expect(hint).toHaveCount(0)
    await page.reload()
    await expect(page.locator("li[data-slide]").first()).toBeVisible()
    await expect(page.getByRole("dialog", { name: "two ways to move" })).toHaveCount(0)
  })

  test("→ through the photos onto the plan goes into the place; ← past the first photo leaves", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "keyboard")
    await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
    await openDiscover(page, "/discover?view=photos") // story 68b: media cards are the "photos" view
    const panel = (i: number) => page.locator(`[data-card-id="${ams1.id}"] [data-panel]`).nth(i)
    // Two photos, then the plan panel: the second → lands on the plan and goes into the place.
    await page.keyboard.press("ArrowRight")
    await expect(panel(1)).toBeInViewport({ ratio: 0.9 })
    await expect(chip(page)).toHaveCount(0)
    await page.keyboard.press("ArrowRight")
    await expect(chip(page)).toContainText("Amsterdam · 3 plans")
    await expect(page).toHaveURL(/place=amsterdam/)
    // Back through the photos, then past the first one: back to everything.
    await page.keyboard.press("ArrowLeft")
    await expect(panel(1)).toBeInViewport({ ratio: 0.9 })
    await page.keyboard.press("ArrowLeft")
    await expect(panel(0)).toBeInViewport({ ratio: 0.9 })
    await expect(chip(page)).toBeVisible()
    await page.keyboard.press("ArrowLeft")
    await expect(chip(page)).toHaveCount(0)
  })
})
