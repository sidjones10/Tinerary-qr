import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn } from "./helpers"

/**
 * Story 98: the homepage sells what the product does now. Hero with Sid's
 * Santorini photo, real featured trips, why tinerary, three linked steps,
 * one bottom button and the footer; signed-in visitors get their home.
 */

const BASE = `http://localhost:${Number(process.env.E2E_PORT || 3100)}`
const SHOTS = process.env.STORY98_SHOTS || ""

const santorini = {
  position: 1,
  id: "98000000-0000-0000-0000-000000000001",
  slug: "santorini-the-caldera-and-the-port-below-it",
  title: "santorini, the caldera and the port below it",
  kind: "trip",
  location: "Santorini, Greece",
  share_precise_location: true,
  start_date: null,
  end_date: null,
  date_tbd: true,
  stop_count: 11,
  day_count: 3,
  author_name: "tinerary picks",
  author_username: "tinerarypicks",
  cover_url: `${BASE}/home/santorini-card-960.jpg`,
  card_url: `${BASE}/home/santorini-card-480.jpg`,
  card_url_2x: `${BASE}/home/santorini-card-960.jpg`,
  card_width: 960,
  card_height: 1200,
}
const more = [2, 3].map((n) => ({ ...santorini, position: n, id: `98000000-0000-0000-0000-00000000000${n}`, slug: `plan-${n}`, title: `Plan Number ${n}`, location: "San Antonio, TX" }))

async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = els.map((el) => [parseFloat(getComputedStyle(el).fontSize), getComputedStyle(el).lineHeight] as const)
    els.forEach((el, i) => {
      el.style.setProperty("font-size", `${sizes[i][0] * 2}px`, "important")
      if (sizes[i][1].endsWith("px")) el.style.setProperty("line-height", `${parseFloat(sizes[i][1]) * 2}px`, "important")
    })
  })
  await page.waitForTimeout(300)
}

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
}

test.describe("story 98: the homepage", () => {
  test("logged out: hero, featured trips, why, how it works, bottom, footer", async ({ page }, info) => {
    await resetMock(0, {}, { homepage_featured: [santorini] })
    const phone = info.project.name === "phone"
    if (phone) await page.setViewportSize({ width: 375, height: 667 })
    const requested: string[] = []
    page.on("request", (r) => requested.push(r.url()))
    await page.goto("/")

    // Story 105: the title tag capitalises the name; everything on the page stays lowercase.
    await expect(page).toHaveTitle("Tinerary: plan a trip, add your people, or steal one")
    const h1 = page.getByRole("heading", { level: 1 })
    await expect(h1).toHaveText("your trip deserves to leave the group chat.")
    await expect(page.getByText("plan it, add your people, or steal a trip from someone who already went. free.")).toBeVisible()
    const start = page.getByRole("link", { name: "start something" }).first()
    const steal = page.getByRole("link", { name: "steal a trip" }).first()
    await expect(start).toHaveAttribute("href", "/start")
    await expect(steal).toHaveAttribute("href", "/discover")
    await expect(page.getByText(/early access/i)).toHaveCount(0)

    // The featured card: cover, title, place, length, made by, steal this trip; opens the plan.
    const card = page.locator("article", { hasText: santorini.title })
    await expect(card.getByRole("link", { name: santorini.title })).toHaveAttribute("href", `/p/${santorini.slug}`)
    await expect(card.getByText("Santorini, Greece")).toBeVisible()
    await expect(card.getByText("3 days · 11 stops")).toBeVisible()
    await expect(card.getByText("made by tinerary picks")).toBeVisible()
    await expect(card.getByRole("link", { name: "steal this trip" })).toHaveAttribute("href", `/steal/${santorini.id}`)
    await expect(card.getByRole("img")).toHaveAttribute("alt", /Santorini, Greece/)

    if (phone) {
      // The first screen shows the headline, both buttons and the top of the first featured card.
      for (const el of [h1, start, steal]) {
        const box = (await el.boundingBox())!
        expect(box.y + box.height).toBeLessThanOrEqual(667)
      }
      const top = (await card.boundingBox())!.y
      expect(top).toBeLessThan(667 - 24)
      // Only the phone photo loads on a phone.
      expect(requested.some((u) => u.includes("santorini-hero-"))).toBe(true)
    } else {
      expect(requested.some((u) => u.includes("santorini-hero-"))).toBe(false)
    }
    // The hero photo of the other layout is never fetched: its <source> is an empty gif.
    const heroSources = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLImageElement>("section[aria-labelledby=home-headline] img")].map((i) => i.currentSrc),
    )
    expect(heroSources.filter((src) => src.startsWith("data:"))).toHaveLength(1)
    expect(heroSources.find((src) => !src.startsWith("data:"))).toContain(phone ? "santorini-hero-" : "santorini-card-")
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/first-screen-${info.project.name}.png` })

    // Why tinerary, under the featured trips, in short lines, then steal a trip.
    const why = page.locator("section", { has: page.locator("#why-heading") })
    await expect(why.getByText("You booked the flight.", { exact: true })).toBeVisible()
    await expect(why.getByRole("link", { name: "steal a trip" })).toHaveAttribute("href", "/discover")
    const order = await page.evaluate(() =>
      ["#featured-heading", "#why-heading", "#how-heading"].map((s) => document.querySelector(s)!.getBoundingClientRect().top),
    )
    expect(order[0]).toBeLessThan(order[1])
    expect(order[1]).toBeLessThan(order[2])

    // How it works: three cards, each one link, no fake inputs, the real answers.
    const how = page.locator("section", { has: page.locator("#how-heading") })
    const steps = how.locator("ol > li")
    await expect(steps).toHaveCount(3)
    for (let i = 0; i < 3; i++) await expect(steps.nth(i).locator("a")).toHaveCount(1)
    await expect(steps.nth(0).locator("a")).toHaveAttribute("href", "/start")
    await expect(steps.nth(1)).toContainText("tinerary.com/p/…")
    await expect(steps.nth(1)).toContainText("no sign-up. just a first name.")
    await expect(steps.nth(1)).toContainText("i'm in · maybe · can't")
    await expect(steps.nth(2).locator("a")).toHaveAttribute("href", "/discover")
    await expect(steps.nth(2).getByRole("img")).toBeVisible()
    await expect(how.locator("input, textarea")).toHaveCount(0)
    await expect(page.getByText(/rsvp/i)).toHaveCount(0)
    await expect(page.locator('a[href^="/event/"]')).toHaveCount(0)

    // The email box is optional and sits below the bottom button.
    const email = page.getByLabel("get new trips by email")
    await expect(email).toBeVisible()
    const bottomStart = page.getByRole("link", { name: "start something" }).last()
    expect((await email.boundingBox())!.y).toBeGreaterThan((await bottomStart.boundingBox())!.y)

    // Footer: no auteurs, journal or press.
    const footer = page.getByRole("navigation", { name: "Footer" })
    for (const name of ["discover", "explore", "about", "terms", "privacy", "support@tinerary.com"]) {
      await expect(footer.getByRole("link", { name })).toBeVisible()
    }
    for (const name of ["auteurs", "journal", "press"]) await expect(footer.getByRole("link", { name })).toHaveCount(0)

    // Every image reserves its size and names the place.
    const imgs = await page.evaluate(() =>
      [...document.querySelectorAll("img")].filter((i) => i.getAttribute("src")?.includes("/home/")).map((i) => [i.getAttribute("width"), i.getAttribute("height"), i.alt]),
    )
    for (const [w, h, alt] of imgs) {
      expect(Number(w)).toBeGreaterThan(0)
      expect(Number(h)).toBeGreaterThan(0)
      expect(alt).toMatch(/santorini/i)
    }

    // Link preview: the first featured plan's cover with the title on it.
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/api\/og\/home/)
    await noSideScroll(page)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/whole-${info.project.name}.png`, fullPage: true })
  })

  test("three featured, at the largest text size", async ({ page }, info) => {
    await resetMock(0, {}, { homepage_featured: [santorini, ...more] })
    await page.goto("/")
    await expect(page.locator("#featured-heading + ul > li")).toHaveCount(3)
    await expect(page.getByRole("link", { name: "Plan Number 2" })).toBeVisible()
    await doubleAllText(page)
    await noSideScroll(page)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/largest-text-${info.project.name}.png`, fullPage: true })
  })

  test("nothing featured: no featured section and no placeholder", async ({ page }) => {
    await resetMock(0, {}, { homepage_featured: [] })
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await expect(page.locator("#featured-heading")).toHaveCount(0)
    await expect(page.getByText(/picking the first trips/i)).toHaveCount(0)
  })

  test("the link preview image draws", async ({ request }) => {
    await resetMock(0, {}, { homepage_featured: [santorini] })
    const res = await request.get("/api/og/home")
    expect(res.status()).toBe(200)
    expect(res.headers()["content-type"]).toContain("image/png")
  })

  test("signed in: / is their own home", async ({ page, context, baseURL }) => {
    await resetMock(0, {}, { homepage_featured: [santorini] })
    await signIn(context, baseURL!)
    await page.goto("/")
    await expect(page.getByRole("heading", { name: "your trip deserves to leave the group chat." })).toHaveCount(0)
    await expect(page.locator("#featured-heading")).toHaveCount(0)
  })
})
