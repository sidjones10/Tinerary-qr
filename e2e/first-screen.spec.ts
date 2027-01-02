import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 119: what opens first. Signed out, the homepage; signed in, full-screen
 * discover, unless "open on" in settings says the next plan or home. The first card is a plan for the person's city.
 */
const BASE = `http://localhost:${Number(process.env.E2E_PORT || 3100)}`
const JO = "abababab-abab-4bab-8bab-abababababab"
const id = (n: number) => `11911911-${String(n).padStart(4, "0")}-4000-8000-000000000000`
const card = (n: number, title: string, location: string, over = {}) => ({
  id: id(n), slug: `first-${n}-ab12`, title, kind: "trip", start_date: "2027-05-02", end_date: "2027-05-05", date_tbd: false, location, share_precise_location: true,
  image_url: null, author_id: JO, author_name: "tinerary picks", author_username: "picks", author_avatar_url: null, steals: 2, saves: 4, saved: false, stop_count: 8,
  first_stops: ["the pearl farmers market", "river walk at dusk", "tacos on the west side"], ...over,
})
const CARDS = [
  card(1, "three days in lisbon", "Lisbon, Portugal"),
  card(2, "san antonio, the weekend between", "San Antonio, TX"),
  card(3, "santorini, the caldera", "Santorini, Greece"),
  card(4, "a night out in austin", "Austin, TX"),
]
const PHOTOS = [2, 3].map((n) => ({ id: id(90 + n), itinerary_id: id(n), kind: "photo", url: `${BASE}/home/santorini-hero-828.jpg`, position: 0, under_review: false }))

const day = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const PLAN = id(50)
const SLUG = "test-lake-weekend"
const plan = (over = {}) => ({
  id: PLAN, slug: SLUG, title: "TEST lake weekend", kind: "trip", location: "Canyon Lake, TX", start_date: day(7), end_date: day(9), date_tbd: false,
  user_id: USER_ID, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true, ...over,
})
const answer = (over = {}) => [{ open_on: null, plan_id: null, plan_slug: null, event_places: [], trip_places: [], ...over }]
const withPlan = { plan_id: PLAN, plan_slug: SLUG }
const next = { ...withPlan, open_on: "next" }

async function seed(opening: unknown, rpc: Record<string, unknown> = {}, trip = plan()) {
  await resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Tess", username: "tess_t" }, { id: JO, name: "tinerary picks", username: "picks" }],
      itineraries: [trip],
      activities: [{ id: id(60), itinerary_id: PLAN, user_id: trip.user_id, title: "check in at the lake house", start_time: null, order_index: 0, day: "Day 1", location: null, description: null }],
      itinerary_cover_media: PHOTOS,
    },
    { my_opening: opening, discover_cards: CARDS, home_plans: [], resolve_trip_slug: PLAN, trip_exists: true, trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }], ...rpc },
  )
}
const full = (page: Page) => page.locator("[data-full-screen]")
const slides = (page: Page) => full(page).locator("li[data-slide]")
const first = (page: Page) => slides(page).first()
const logged = async (name: string) => (await mock()).log.filter((l) => l.method === "RPC" && l.table === name).map((l) => l.body)
const opens = async () => (await logged("log_app_open")).map((b) => b.p_screen)
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-119", { recursive: true })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/story-119/${name}-${test.info().project.name}.png` })
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("discover_full_hint_seen", "1")
    localStorage.setItem("discover_swipe_hint_seen", "1")
  })
})

test.describe("a phone set to US English on central time", () => {
  test.use({ timezoneId: "America/Chicago" })

  test("no plans: full-screen discover, on the san antonio plan, labelled", async ({ page, context, baseURL }) => {
    await seed(answer())
    await signIn(context, baseURL!)
    await page.goto("/")
    await expect(full(page)).toBeVisible()
    await expect(page).toHaveURL(/\/discover\?view=full$/)
    await expect(first(page)).toHaveAttribute("data-plan", id(2))
    await expect(first(page).locator("[data-near]")).toHaveText("near you · san antonio")
    await expect(full(page).locator("[data-near]")).toHaveCount(1)
    await expect(slides(page)).toHaveCount(4)
    await expect.poll(opens).toEqual(["discover"])
    await shot(page, "discover-near-you")
    await largestText(page)
    expect(await overflow(page)).toBeLessThanOrEqual(1)
    await shot(page, "discover-near-you-largest")
  })

  test("signed out, no card claims to be near them", async ({ page }) => {
    await seed(null)
    await page.goto("/discover?view=full")
    await expect(first(page)).toHaveAttribute("data-plan", id(1))
    await expect(full(page).locator("[data-near]")).toHaveCount(0)
  })
})

test("their plans' city comes before anything else; a card with no photo has the label too", async ({ page, context, baseURL }) => {
  await seed(answer({ event_places: ["austin"], trip_places: ["Lisbon", "Lisbon"] }))
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(first(page)).toHaveAttribute("data-plan", id(4))
  await expect(first(page).locator("[data-near]")).toHaveText("near you · austin")
  await shot(page, "discover-near-you-no-photo")
})

test("no plan for their city: discover's own first card and no label", async ({ page, context, baseURL }) => {
  await seed(answer({ event_places: ["Boise, ID"] }))
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(first(page)).toHaveAttribute("data-plan", id(1))
  await expect(full(page).locator("[data-near]")).toHaveCount(0)
})

test("set to whatever's next, with a plan next week: opens on it, 'in 7 days' at the top; home is one tap away and stays", async ({ page, context, baseURL }) => {
  await seed(answer(next))
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(page).toHaveURL(new RegExp(`/p/${SLUG}$`))
  await expect(page.getByRole("heading", { level: 1, name: "TEST lake weekend" })).toBeVisible()
  await expect(page.getByText("in 7 days", { exact: true })).toBeInViewport()
  await expect.poll(opens).toEqual(["plan"])
  await shot(page, "plan")
  await page.getByRole("banner").getByRole("link", { name: "tinerary, home" }).locator("visible=true").click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { name: "coming up" }).or(page.getByRole("heading", { name: "nothing planned yet. let’s fix that." }))).toBeVisible()
  await page.reload()
  await page.waitForTimeout(1200)
  await expect(page).toHaveURL(/\/$/)
  expect(await opens()).toEqual(["plan"])
})

test("'in 7 days' at the largest text", async ({ page, context, baseURL }) => {
  await seed(answer(withPlan))
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("in 7 days", { exact: true })).toBeVisible()
  await largestText(page)
  expect(await overflow(page)).toBeLessThanOrEqual(1)
  await shot(page, "plan-largest")
  expect(await opens()).toEqual([])
})

test("someone who found the plan on discover isn't told how many days", async ({ page }) => {
  await seed(null, {}, plan({ user_id: JO, show_on_discover: true }))
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.getByRole("link", { name: /steal this trip/ }).first()).toBeVisible()
  await expect(page.getByText("in 7 days", { exact: true })).toHaveCount(0)
})

test("nothing picked, it opens on discover even with a plan next week; set to my plans, on home", async ({ page, context, baseURL }) => {
  await seed(answer(withPlan))
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(full(page)).toBeVisible()
  await seed(answer({ ...withPlan, open_on: "plans" }))
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "nothing planned yet. let’s fix that." })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(opens).toEqual(["my plans"])
})

test("a plan waiting for the emailed link is never skipped", async ({ page, context, baseURL }) => {
  await seed(answer(next))
  await signIn(context, baseURL!)
  await context.addInitScript(() => {
    const entry = { key: "w1", kind: "plan", title: "TEST waiting", email: "other@example.com", path: "/start", createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 }
    localStorage.setItem("tinerary-waiting-to-confirm", JSON.stringify([entry]))
  })
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "1 plan waiting for you to confirm" })).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(page).toHaveURL(/\/$/)
})

test("before the database change, home opens as it did", async ({ page, context, baseURL }) => {
  await seed({ __error: { code: "PGRST202", message: "Could not find the function" } })
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "nothing planned yet. let’s fix that." })).toBeVisible()
})

test("settings: 'open on' saves as it's tapped, and says where 'near you' comes from", async ({ page, context, baseURL }) => {
  await seed(answer({ event_places: ["San Antonio, TX"] }))
  await signIn(context, baseURL!)
  await page.goto("/settings?section=open-on")
  await expect(page.getByRole("radio", { name: "discover, full screen" })).toBeChecked()
  await expect(page.getByText("we use the city from your plans, never your location.")).toBeVisible()
  await page.getByRole("heading", { name: "near you" }).evaluate((el) => el.scrollIntoView({ block: "end" }))
  await shot(page, "settings")
  await page.getByRole("radio", { name: /whatever’s next/ }).click()
  await expect(page.getByText("saved.", { exact: true })).toBeVisible()
  expect((await mock()).tables.user_preferences).toMatchObject([{ user_id: USER_ID, open_on: "next" }])
  await largestText(page)
  expect(await overflow(page)).toBeLessThanOrEqual(1)
  // Every choice's words stay inside its box.
  for (const box of await page.getByRole("radio").all()) expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.getByRole("radio", { name: "discover, full screen" }).evaluate((el) => el.scrollIntoView({ block: "center" }))
  await shot(page, "settings-largest")
})

test("the same choice is under 'more' in full screen, only when signed in", async ({ page, context, baseURL }) => {
  await seed(answer())
  await page.goto("/discover?view=full")
  await first(page).getByRole("button", { name: "more", exact: true }).first().click()
  await expect(page.getByRole("menuitem", { name: "copy link" })).toBeVisible()
  await expect(page.getByRole("menuitemradio")).toHaveCount(0)
  await signIn(context, baseURL!)
  await page.goto("/discover?view=full")
  await first(page).getByRole("button", { name: "more", exact: true }).first().click()
  await expect(page.getByRole("menuitemradio", { name: "discover, full screen" })).toBeChecked()
  await page.getByRole("menuitemradio", { name: "my plans" }).click()
  await expect(page.getByRole("menuitemradio", { name: "my plans" })).toBeChecked()
  await shot(page, "more-menu")
  await expect.poll(async () => (await mock()).tables.user_preferences?.map((p) => p.open_on)).toContain("plans")
})

test("signed out: the homepage, and tapping a featured card opens full screen on that card", async ({ page }) => {
  const photo = `${BASE}/home/santorini-card-960.jpg`
  const featured = [3, 2, 4].map((n, i) => ({ ...CARDS[n - 1], position: i + 1, day_count: 3, cover_url: photo, card_url: photo, card_url_2x: photo, card_width: 960, card_height: 1200 }))
  await seed(null, { homepage_featured: featured })
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("your trip deserves to leave the group chat.")
  await expect.poll(opens).toEqual(["homepage"])
  const link = page.getByRole("link", { name: "san antonio, the weekend between" })
  // Search engines still follow the plan's own page.
  await expect(link).toHaveAttribute("href", "/p/first-2-ab12")
  await link.click()
  await expect(full(page)).toBeVisible()
  await expect(slides(page).nth(1)).toHaveAttribute("data-plan", id(2))
  await expect(slides(page).nth(1).getByRole("heading")).toBeInViewport({ ratio: 1 })
  expect(await slides(page).evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.plan))).toEqual([3, 2, 4, 1].map(id))
  await page.goBack()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("your trip deserves to leave the group chat.")
})
