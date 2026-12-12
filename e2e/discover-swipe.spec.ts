import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn } from "./helpers"

/**
 * Story 88: swiping on discover feels like a native feed.
 *
 * Both directions are the browser's own scrolling with snap points: up and
 * down between plans, sideways between a plan's photos. A flick lands on
 * exactly the next one (snap-stop: always), the browser locks a gesture to
 * one direction, only the cards near the screen are drawn, the next card's
 * first photo is fetched before it is needed, nothing moves as photos load,
 * and with reduced motion every move is instant.
 */

const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const COUNT = 30
const id = (n: number) => `88888888-${String(n).padStart(4, "0")}-4000-8000-000000000000`
const IMG = "https://img.discover.test"

const card = (n: number) => ({
  id: id(n),
  slug: `plan-${n}-ab12`,
  title: `swipe plan ${n}`,
  kind: "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  // A different town each, so a sideways swipe never turns into place mode here.
  location: `town ${n}, Portugal`,
  share_precise_location: true,
  image_url: `${IMG}/cover-${n}.svg`,
  author_id: OWNER,
  author_name: "maya",
  author_username: "maya",
  author_avatar_url: null,
  steals: 2,
  saves: 4,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})

// Every plan has two photos, so full screen (story 101) draws a row of three panels on each.
const media = (n: number) =>
  [0, 1].map((i) => ({
    id: `99999999-${String(n).padStart(4, "0")}-4000-8000-00000000000${i}`,
    itinerary_id: id(n),
    kind: "photo",
    url: `${IMG}/plan-${n}-photo-${i + 1}.svg`,
    position: i,
    under_review: false,
  }))

const CARDS = Array.from({ length: COUNT }, (_, i) => card(i + 1))

async function seed() {
  await resetMock(
    0,
    {
      profiles: [{ id: OWNER, name: "maya", username: "maya" }],
      itineraries: CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true })),
      itinerary_cover_media: CARDS.flatMap((_, i) => media(i + 1)),
    },
    { discover_cards: CARDS },
  )
}

/** Photos come from a stand-in host, so the test can see which ones were asked for. */
async function servePhotos(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.route(`${IMG}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    asked.push(name)
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="#333"/></svg>`,
    })
  })
  return asked
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
  await seed()
})

const feed = (page: Page) => page.locator("ul[data-feed]")
const slides = (page: Page) => page.locator("ul[data-feed] > li[data-slide]")

test("both directions snap natively, and a flick can never skip a card or a photo", async ({ page }) => {
  await servePhotos(page)
  await page.goto("/discover?view=full")
  await expect(page.getByText("swipe plan 1").first()).toBeVisible()

  const list = await feed(page).evaluate((el) => {
    const s = getComputedStyle(el)
    return { type: s.scrollSnapType, overflow: s.overflowY }
  })
  expect(list.type).toContain("y")
  expect(list.type).toContain("mandatory")
  expect(list.overflow).toBe("auto")

  // Every plan in the feed stops a flick: one card per swipe, however hard.
  const stops = await slides(page).evaluateAll((els) => els.map((el) => getComputedStyle(el).scrollSnapStop))
  expect(stops.length).toBe(COUNT)
  expect(new Set(stops)).toEqual(new Set(["always"]))

  const row = page.locator("[data-panels]").first()
  const sideways = await row.evaluate((el) => {
    const s = getComputedStyle(el)
    const panels = [...el.querySelectorAll<HTMLElement>(":scope > [data-panel]")].map((p) => getComputedStyle(p).scrollSnapStop)
    return { type: s.scrollSnapType, overflowX: s.overflowX, overflowY: s.overflowY, panels }
  })
  expect(sideways.type).toContain("x")
  expect(sideways.type).toContain("mandatory")
  expect(sideways.overflowX).toBe("auto")
  expect(sideways.overflowY).toBe("hidden")
  expect(new Set(sideways.panels)).toEqual(new Set(["always"]))
})

test("nothing inside a card holds on to an up or down swipe: the feed is the only thing that moves", async ({ page }) => {
  await servePhotos(page)
  for (const view of ["standard", "full"]) {
    await page.goto(view === "full" ? "/discover?view=full" : "/discover")
    await expect(page.getByText("swipe plan 1").first()).toBeVisible()
    // A card that scrolls on its own inside the feed (largest text) must hand
    // the swipe back to the feed at its end, not swallow it.
    const trapping = await slides(page)
      .first()
      .evaluate((li) =>
        [...li.querySelectorAll<HTMLElement>("*")]
          .filter((el) => {
            const s = getComputedStyle(el)
            return (s.overflowY === "auto" || s.overflowY === "scroll") && s.overscrollBehaviorY !== "auto"
          })
          .map((el) => el.className.toString().slice(0, 60)),
      )
    expect(trapping, `${view} view`).toEqual([])
  }
})

test("only the cards near the screen are drawn, and the rest keep their room", async ({ page }) => {
  await servePhotos(page)
  await page.goto("/discover?view=full")
  await expect(page.getByText("swipe plan 1").first()).toBeVisible()

  // Every plan has its slot, so the feed scrolls the same distance as before.
  await expect(slides(page)).toHaveCount(COUNT)
  const drawn = () => page.locator("ul[data-feed] [data-card-id]").count()
  expect(await drawn()).toBeLessThanOrEqual(5)

  const height = await slides(page).first().evaluate((el) => el.getBoundingClientRect().height)
  const far = await slides(page).nth(20).evaluate((el) => el.getBoundingClientRect().height)
  expect(Math.abs(far - height)).toBeLessThan(1)

  // Move down a few: the window moves with them.
  for (let n = 2; n <= 6; n++) {
    await page.keyboard.press("ArrowDown")
    await expect(page.locator("ul[data-feed] [data-card-id]").filter({ hasText: `swipe plan ${n}` }).first()).toBeInViewport({ ratio: 0.9 })
  }
  await expect(page.locator("ul[data-feed] [data-card-id]").filter({ hasText: "swipe plan 6" }).first()).toBeVisible()
  expect(await drawn()).toBeLessThanOrEqual(5)
  await expect(page.locator("ul[data-feed] [data-card-id]").filter({ hasText: "swipe plan 1" })).toHaveCount(0)
})

test("the card on screen loads its first photo straight away, and the next card's first photo is fetched before it is needed", async ({ page }) => {
  const asked = await servePhotos(page)
  await page.goto("/discover?view=full")
  await expect(page.getByText("swipe plan 1").first()).toBeVisible()

  const first = page.locator("[data-card-id] img[data-cover]").first()
  await expect(first).toHaveAttribute("loading", "eager")
  await expect(first).toHaveAttribute("fetchpriority", "high")

  // Before anyone moves: plan 2's first photo has already been asked for.
  await expect.poll(() => asked.includes("plan-2-photo-1.svg")).toBe(true)
  // Nothing from far down the feed.
  expect(asked.some((name) => name.startsWith("plan-10-"))).toBe(false)

  await page.keyboard.press("ArrowDown")
  await expect.poll(() => asked.includes("plan-3-photo-1.svg")).toBe(true)
})

test("nothing moves on the page as photos arrive", async ({ page }) => {
  // Photos arrive late, after the cards are drawn.
  await page.route(`${IMG}/**`, async (route) => {
    await new Promise((r) => setTimeout(r, 600))
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300"><rect width="1200" height="300" fill="#333"/></svg>`,
    })
  })
  await page.addInitScript(() => {
    const w = window as unknown as { __shift: number }
    w.__shift = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
        if (!entry.hadRecentInput) w.__shift += entry.value
      }
    }).observe({ type: "layout-shift", buffered: true })
  })
  for (const view of ["standard", "full"]) {
    await page.goto(view === "full" ? "/discover?view=full" : "/discover")
    await expect(page.getByText("swipe plan 1").first()).toBeVisible()
    const before = await page.evaluate(() => (window as unknown as { __shift: number }).__shift)
    await page.waitForTimeout(1500)
    await page.keyboard.press("ArrowDown")
    await page.waitForTimeout(1500)
    const after = await page.evaluate(() => (window as unknown as { __shift: number }).__shift)
    expect(after - before, `${view} view`).toBeLessThan(0.01)
  }
})

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" })

  test("moving snaps straight to the next card and photo, with no animation", async ({ page }) => {
    await servePhotos(page)
    await page.goto("/discover?view=full")
    await expect(page.getByText("swipe plan 1").first()).toBeVisible()
    const behaviour = await feed(page).evaluate((el) => [
      getComputedStyle(el).scrollBehavior,
      getComputedStyle(el.querySelector("[data-panels]")!).scrollBehavior,
    ])
    expect(behaviour).toEqual(["auto", "auto"])

    // One frame after the key, the feed is already there.
    const landed = await page.evaluate(async () => {
      const list = document.querySelector<HTMLElement>("ul[data-feed]")!
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const second = list.querySelectorAll<HTMLElement>("li[data-slide]")[1]
      return Math.abs(list.scrollTop - second.offsetTop)
    })
    expect(landed).toBeLessThan(2)
  })
})

test("a phone flick moves exactly one card, and a slightly sideways swipe up never moves the photos", async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== "phone", "touch gestures are a phone thing")
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true })
  await context.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
  const page = await context.newPage()
  await servePhotos(page)
  await page.goto("/discover?view=full")
  await expect(page.getByText("swipe plan 1").first()).toBeVisible()
  const cdp = await context.newCDPSession(page)
  const box = (await feed(page).boundingBox())!
  // Not too low: the test browser's own window is shorter than the phone it imitates.
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height * 0.6) }
  /** A finger put down, dragged by (dx, dy) over `ms`, and lifted. */
  const drag = async (dx: number, dy: number, ms: number) => {
    const steps = 8
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] })
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: Math.round(from.x + (dx * i) / steps), y: Math.round(from.y + (dy * i) / steps) }],
      })
      await page.waitForTimeout(ms / steps)
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }

  const position = () =>
    page.evaluate(() => {
      const list = document.querySelector<HTMLElement>("ul[data-feed]")!
      const all = [...list.querySelectorAll<HTMLElement>("li[data-slide]")]
      const index = all.findIndex((el) => Math.abs(el.offsetTop - list.scrollTop) < 2)
      const row = all[Math.max(0, index)].querySelector<HTMLElement>("[data-panels]")
      return { index, rowLeft: row?.scrollLeft ?? 0 }
    })
  const settled = async (want: { index: number; rowLeft: number }) => {
    await expect.poll(position, { timeout: 5000 }).toEqual(want)
    // Still there once any momentum has run out.
    await page.waitForTimeout(600)
    expect(await position()).toEqual(want)
  }

  // A hard, fast flick up, most of the screen in 60 ms: exactly one plan.
  await drag(0, -420, 60)
  await settled({ index: 1, rowLeft: 0 })

  // Up, drifting sideways: only the feed moves, the photos stay where they are.
  await drag(-60, -320, 120)
  await settled({ index: 2, rowLeft: 0 })

  // Sideways, drifting up: one photo, and the feed stays put.
  const width = await page.locator(`li[data-slide]:nth-child(3) [data-panels]`).evaluate((el) => el.clientWidth)
  await drag(-240, -40, 120)
  await settled({ index: 2, rowLeft: width })

  // And a hard sideways flick from there lands on the next panel, not past it.
  await drag(-300, 0, 60)
  await settled({ index: 2, rowLeft: width * 2 })
  await context.close()
})

test("at the largest text size a card taller than the screen scrolls to its end, then the next swipe moves on", async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== "phone", "touch gestures are a phone thing")
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true })
  await context.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
  const page = await context.newPage()
  await servePhotos(page)
  for (const view of ["standard", "full"]) {
    await page.goto(view === "full" ? "/discover?view=full" : "/discover")
    await expect(page.getByText("swipe plan 1").first()).toBeVisible()
    // Every piece of text at twice its size, as in discover-views.spec.ts.
    await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>("body *")]
      const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
      document.documentElement.style.fontSize = "200%"
      all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
    })
    // The bigger header pushes the feed down the page: let it measure again.
    await page.evaluate(() => window.dispatchEvent(new Event("resize")))
    const cdp = await context.newCDPSession(page)
    const index = () =>
      page.evaluate(() => {
        const list = document.querySelector<HTMLElement>("ul[data-feed]")!
        return Math.round(list.scrollTop / list.clientHeight)
      })
    // The words are taller than the card, so the first swipes read on inside
    // it. Once it is at its end the feed takes over, one plan at a time.
    let swipes = 0
    while ((await index()) === 0 && swipes < 12) {
      swipes++
      // Put the finger on the part of the feed that is on screen.
      await feed(page).evaluate((el) => el.scrollIntoView({ block: "end" }))
      const box = (await feed(page).boundingBox())!
      const x = Math.round(box.x + box.width / 2)
      const y = Math.round(Math.min(box.y + box.height * 0.85, 640))
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      for (let i = 1; i <= 8; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - i * 40 }] })
        await page.waitForTimeout(10)
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await page.waitForTimeout(700)
    }
    expect(await index(), `${view} view`).toBe(1)
  }
  await context.close()
})

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("the feed moves the same way: one plan per step, only the nearby ones drawn", async ({ page }) => {
    await servePhotos(page)
    await page.goto("/discover?view=full")
    await expect(page.getByText("swipe plan 1").first()).toBeVisible()
    const stops = await slides(page).evaluateAll((els) => els.map((el) => getComputedStyle(el).scrollSnapStop))
    expect(new Set(stops)).toEqual(new Set(["always"]))
    await page.keyboard.press("ArrowDown")
    await expect(page.locator("ul[data-feed] [data-card-id]").filter({ hasText: "swipe plan 2" }).first()).toBeInViewport({ ratio: 0.9 })
    expect(await page.locator("ul[data-feed] [data-card-id]").count()).toBeLessThanOrEqual(5)
  })
})

// Story 88, Sid's pick on 12 Dec: on a phone the plan card fits its slot, so
// one swipe always moves one plan in plans view too.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

for (const [name, height] of [
  ["a small iphone (se) in safari", 553],
  ["an iphone mini in safari", 629],
  ["a current iphone in safari", 664],
] as const) {
  test(`plans view on ${name}: every kind of plan card fits one screen, and one swipe moves one plan`, async ({ browser, baseURL }) => {
    test.skip(test.info().project.name !== "phone", "a phone thing")
    // With and without a cover photo, short and two-line titles, alone in its place and not.
    const variants = [
      { ...card(1), title: "weekend in porto" },
      { ...card(2), title: "a much longer title that runs on to a second line for sure", location: "Lisbon, Portugal" },
      { ...card(3), title: "no photo plan", image_url: null },
      { ...card(4), title: "no photo and a much longer title that runs to two lines", image_url: null, location: "Lisbon, Portugal" },
      { ...card(5), title: "the last one" },
    ]
    await resetMock(
      0,
      {
        profiles: [{ id: OWNER, name: "maya", username: "maya" }],
        itineraries: variants.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true })),
      },
      { discover_cards: variants },
    )
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })
    await context.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
    const page = await context.newPage()
    await servePhotos(page)
    await page.goto("/discover")
    await expect(page.getByText("weekend in porto").first()).toBeVisible()
    // The title band is for wider screens; the heading is still there for screen readers.
    await expect(page.getByRole("heading", { name: "discover", level: 1 })).toHaveCount(1)
    await expect(page.locator(".bg-brand").filter({ has: page.getByRole("heading", { name: "discover", level: 1 }) })).toHaveCount(0)

    const cdp = await context.newCDPSession(page)
    const index = () =>
      page.evaluate(() => {
        const list = document.querySelector<HTMLElement>("ul[data-feed]")!
        return list.scrollTop / list.clientHeight
      })
    for (let i = 0; i < variants.length - 1; i++) {
      // Nothing to scroll inside the card, and the way on is on it.
      const fit = await slides(page)
        .nth(i)
        .locator("[data-card-id]")
        .evaluate((el) => ({ content: el.scrollHeight, room: el.clientHeight }))
      expect(fit.content, `${variants[i].title}: ${fit.content}px of card in ${fit.room}px`).toBeLessThanOrEqual(fit.room + 1)
      await expect(slides(page).nth(i).getByRole("link", { name: "steal this trip" })).toBeInViewport({ ratio: 1 })
      await expect(slides(page).nth(i).getByRole("link", { name: /^open/ })).toBeInViewport({ ratio: 1 })

      await feed(page).evaluate((el) => el.scrollIntoView({ block: "end" }))
      const box = (await feed(page).boundingBox())!
      const x = Math.round(box.x + box.width / 2)
      const y = Math.round(Math.min(box.y + box.height * 0.7, height - 60, 640))
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      for (let step = 1; step <= 8; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 30 }] })
        await page.waitForTimeout(10)
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await expect.poll(index, { timeout: 5000 }).toBe(i + 1)
    }
    await context.close()
  })
}
