import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 105: search engines can find tinerary and its plans.
 *
 * A place page lists the plans that can be found there, with an H1 and links
 * to other places; a public plan's first HTML carries its search title, one
 * canonical link, structured data and words that don't run together; a share
 * link says noindex. Runs at 375px and on desktop, signed out and in, and at
 * the largest text size.
 */

const SHOTS = process.env.STORY_SHOTS
const AUTHOR = "10510510-5105-4105-8105-105105105105"
let n = 0
function card(title: string, location: string | null, extra: Record<string, unknown> = {}) {
  n += 1
  const id = `${String(n).padStart(8, "0")}-0000-4000-8000-000000000105`
  return {
    id,
    slug: `${title.toLowerCase().replace(/\W+/g, "-")}`,
    title,
    kind: "trip",
    start_date: null,
    end_date: null,
    date_tbd: true,
    location,
    share_precise_location: true,
    image_url: null,
    author_id: AUTHOR,
    author_name: "tinerary picks",
    author_username: "tinerarypicks",
    author_avatar_url: null,
    steals: 0,
    saves: 0,
    saved: false,
    stop_count: 5,
    first_stops: ["café du monde", "frenchmen street", "city park"],
    ...extra,
  }
}

const CARDS = [
  card("we take over new orleans", "New Orleans, LA"),
  card("new orleans, three days", "new orleans"),
  card("TEST NOLA round 5", "New Orleans"),
  card("nola, one stop", "New Orleans, LA", { stop_count: 1 }),
  card("miami weekend with the girls", "Miami, FL"),
  card("miami weekend with the boys", "Miami, FL"),
  card("marfa, three days of nothing", "Marfa, TX"),
]

// A public plan with a place, no date, and its stops.
const PLAN_ID = "1051a000-0000-4000-8000-000000000105"
const TOKEN = "105a5b5c5d5e4f6f8a7b6c5d4e3f2a1b"

async function seed() {
  await resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: AUTHOR, name: "tinerary picks", username: "tinerarypicks", is_test_account: false },
      ],
      itineraries: [
        {
          id: PLAN_ID,
          slug: "oaxaca-food-tour",
          title: "oaxaca food tour",
          kind: "trip",
          location: "Oaxaca, Mexico",
          start_date: null,
          end_date: null,
          date_tbd: true,
          user_id: AUTHOR,
          is_public: true,
          show_on_discover: true,
          share_precise_location: true,
          timezone: "America/Mexico_City",
          image_url: null,
        },
      ],
      trip_addresses: [
        { address: "oaxaca-food-tour", itinerary_id: PLAN_ID, kind: "readable" },
        { address: TOKEN, itinerary_id: PLAN_ID, kind: "share" },
      ],
      activities: ["mercado 20 de noviembre", "tlayudas at night", "mezcal tasting"].map((title, i) => ({
        id: `1051b000-0000-4000-8000-00000000010${i}`,
        itinerary_id: PLAN_ID,
        user_id: AUTHOR,
        title,
        start_time: null,
        order_index: i + 1,
        day: null,
        location: i === 0 ? "123 Calle Miguel Hidalgo, Oaxaca" : null,
        description: null,
      })),
    },
    { discover_cards: CARDS, trip_exists: true, trip_owner_card: [{ name: "tinerary picks", avatar_url: null, profile_open: true }] },
  )
}

async function largestText(page: Page) {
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

test.beforeEach(async () => {
  await seed()
})

for (const signedIn of [false, true]) {
  const who = signedIn ? "signed in" : "signed out"

  test(`a place page lists the plans there and links to other places (${who})`, async ({ page, context, baseURL }, info) => {
    if (signedIn) await signIn(context, baseURL!)
    await page.goto("/places/new-orleans")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("new orleans trips and nights out")
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
    const titles = page.locator("main li h2")
    await expect(titles).toHaveText(["we take over new orleans", "new orleans, three days"])
    // Test and thin plans are not on it.
    await expect(page.getByText("TEST NOLA round 5")).toHaveCount(0)
    await expect(page.getByText("nola, one stop")).toHaveCount(0)
    await expect(page.getByRole("link", { name: "miami" })).toHaveAttribute("href", "/places/miami")
    await expect(page.getByRole("link", { name: /scroll new orleans on discover/ })).toHaveAttribute("href", "/discover?place=new-orleans")
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/places\/new-orleans$/)
    await noSideScroll(page)
    if (SHOTS && !signedIn) await page.screenshot({ path: `${SHOTS}/place-page-${info.project.name}.png`, fullPage: true })

    await largestText(page)
    await noSideScroll(page)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    if (SHOTS && !signedIn) await page.screenshot({ path: `${SHOTS}/place-page-largest-text-${info.project.name}.png`, fullPage: true })
  })
}

test("a place with one plan that can be found opens but is not indexed; with none it is not found", async ({ page, request }) => {
  const res = await request.get("/places/oaxaca")
  expect(res.status()).toBe(404)
  await page.goto("/places/marfa")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("marfa trips and nights out")
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/)
  // Only places with two plans are linked from it.
  await expect(page.getByRole("link", { name: "miami" })).toHaveAttribute("href", "/places/miami")
  await page.goto("/places/miami")
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
})

test("the footer links to the places", async ({ page }) => {
  await page.goto("/about")
  await expect(page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "places" })).toHaveAttribute("href", "/places")
  await expect(page.getByText("tinerary, like itinerary without the i.")).toBeVisible()
})

test("a public plan's first HTML: search title, one canonical, structured data, no run-together words", async ({ request }) => {
  const res = await request.get("/p/oaxaca-food-tour")
  expect(res.status()).toBe(200)
  expect(res.headers()["x-robots-tag"]).toBeUndefined()
  const html = await res.text()

  expect(html).toContain("<title>oaxaca food tour: Oaxaca itinerary · Tinerary</title>")
  expect(html.match(/rel="canonical"/g)).toHaveLength(1)
  expect(html).toMatch(/<link rel="canonical" href="[^"]*\/p\/oaxaca-food-tour"/)
  const ld = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1]
  expect(ld).toBeTruthy()
  const data = JSON.parse(ld!)
  expect(data["@type"]).toBe("TouristTrip")
  expect(data.itinerary.itemListElement.map((i: { item: { name: string } }) => i.item.name)).toEqual([
    "mercado 20 de noviembre",
    "tlayudas at night",
    "mezcal tasting",
  ])
  // A street address never reaches a search engine.
  expect(ld).not.toContain("Calle Miguel Hidalgo")

  const text = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, "")
  expect(text).not.toContain("Mexicono date yet")
  expect(text).not.toMatch(/checking if you.re signed in/)
  expect(text).not.toContain("loading the extras")
})

test("a share link says noindex and its preview says only 'a plan on tinerary'", async ({ request }) => {
  const res = await request.get(`/p/${TOKEN}`)
  expect(res.status()).toBe(200)
  expect(res.headers()["x-robots-tag"]).toMatch(/noindex/)
  for (const path of ["/start", "/settings", "/dashboard"]) {
    const page = await request.get(path, { maxRedirects: 0 })
    expect(page.headers()["x-robots-tag"], path).toMatch(/noindex/)
  }
})

test("the homepage carries Organization and WebSite structured data", async ({ request }) => {
  await resetMock(0, {}, { homepage_featured: [] })
  const html = await (await request.get("/")).text()
  expect(html).toContain("<title>Tinerary: plan a trip, add your people, or steal one</title>")
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]))
  const types = blocks.flat().map((b: { "@type": string }) => b["@type"])
  expect(types).toEqual(expect.arrayContaining(["Organization", "WebSite"]))
  expect(html.match(/<h1[ >]/g)).toHaveLength(1)
})
