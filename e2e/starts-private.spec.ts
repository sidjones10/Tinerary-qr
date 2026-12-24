import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 92: public is preselected, but a plan with an address starts private.
 *
 * - The choice is the first thing on the last create step, public first.
 * - An address, a note, a photo or a family starter makes it start private,
 *   and one line says why. The owner can switch it, and then it stays.
 * - A stolen copy is asked the same question by the same rule.
 * - A plan with no cover shows the gradient, never a picture nobody chose.
 * Each test runs at 375px and on desktop.
 */

const PUBLIC = "anyone with the link or on discover"
const PRIVATE = "only people i add"
const ADDRESS_LINE = "this has an address in it, so it starts private."
const COPY_ID = "92929292-0000-4000-8000-000000000001"
const SOURCE_ID = "92929292-0000-4000-8000-000000000002"

const chooser = (page: Page) => page.getByRole("group", { name: "who can see it" })
const option = (page: Page, name: string) => chooser(page).getByRole("button", { name })
const because = (page: Page) => chooser(page).getByRole("status")

async function expectPicked(page: Page, picked: string) {
  await expect(option(page, picked)).toHaveAttribute("aria-pressed", "true")
  await expect(option(page, picked === PUBLIC ? PRIVATE : PUBLIC)).toHaveAttribute("aria-pressed", "false")
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      const [size, line] = styles[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
}

/** Nothing in the chooser runs off the side or is cut. */
async function fits(page: Page) {
  const wide = await chooser(page).evaluate((el) => {
    const edge = document.documentElement.clientWidth
    return [el, ...el.querySelectorAll<HTMLElement>("button, p, span")]
      .filter((n) => n.getBoundingClientRect().right > edge + 1 || (n as HTMLElement).scrollWidth > (n as HTMLElement).clientWidth + 1 && getComputedStyle(n).overflow === "hidden")
      .filter((n) => !n.classList.contains("sr-only") && !n.closest(".sr-only"))
      .map((n) => n.textContent)
  })
  expect(wide).toEqual([])
}

async function shot(page: Page, name: string) {
  const dir = process.env.STORY_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${dir}/${name}-${test.info().project.name}.png` })
}

async function addStop(page: Page) {
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("tacos at la gloria")
  await page.locator("#plan-title").focus()
}

async function typeAddress(page: Page, address: string) {
  await page.getByRole("button", { name: /details for stop 1/ }).click()
  await page.getByPlaceholder("add an address").fill(address)
}

test("a plan with no address has public preselected, first on the step and above the stops", async ({ page }) => {
  await resetMock()
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("TEST taco tuesday")
  await addStop(page)
  await expectPicked(page, PUBLIC)
  await expect(because(page)).toHaveText("")

  const names = await chooser(page).getByRole("button").allTextContents()
  expect(names[0]).toContain(PUBLIC)
  expect(names[1]).toContain(PRIVATE)
  const [choice, title, stop] = await Promise.all([chooser(page).boundingBox(), page.locator("#plan-title").boundingBox(), page.getByRole("button", { name: /details for stop 1/ }).boundingBox()])
  expect(choice!.y).toBeLessThan(title!.y)
  expect(choice!.y).toBeLessThan(stop!.y)
  await shot(page, "1-public-preselected")
})

test("adding a street address flips it to private and says why; the owner can switch it back and it stays", async ({ page, context, baseURL }) => {
  await resetMock(0, {}, { account_is_private: false })
  await signIn(context, baseURL!)
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("TEST dinner at mine")
  await addStop(page)
  await typeAddress(page, "Pearl district")
  await expectPicked(page, PUBLIC)

  await page.getByPlaceholder("add an address").fill("312 Pearl Pkwy")
  await expectPicked(page, PRIVATE)
  await expect(because(page)).toHaveText(ADDRESS_LINE)
  // Also right above the send button, where the thumb is.
  await expect(page.locator("[data-private-because]").filter({ hasText: ADDRESS_LINE })).toHaveCount(2)
  await shot(page, "2-address-starts-private")

  await largestText(page)
  await fits(page)
  await shot(page, "2-address-starts-private-largest-text")
  await page.reload()
  await expectPicked(page, PRIVATE)
  await expect(because(page)).toHaveText(ADDRESS_LINE)

  // Their call: one tap and a confirm, and more typing doesn't undo it.
  await option(page, PUBLIC).click()
  await page.getByRole("button", { name: "make it public" }).click()
  await expectPicked(page, PUBLIC)
  await expect(because(page)).toHaveText("")
  await page.locator("#plan-title").fill("TEST dinner at mine, again")
  await expectPicked(page, PUBLIC)

  await page.getByRole("button", { name: "add people" }).filter({ visible: true }).first().click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  const [made] = (await mock()).tables.itineraries
  expect([made.is_public, made.show_on_discover]).toEqual([true, true])
})

test("a plan sent while the rule holds is private, not the old state with a dead link", async ({ page, context, baseURL }) => {
  await resetMock(0, {}, { account_is_private: false })
  await signIn(context, baseURL!)
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("TEST dinner at mine")
  await addStop(page)
  await typeAddress(page, "312 Pearl Pkwy")
  await page.getByRole("button", { name: "add people" }).filter({ visible: true }).first().click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  const [made] = (await mock()).tables.itineraries
  expect([made.is_public, made.show_on_discover]).toEqual([true, false])
})

test("the reunion starter starts private", async ({ page }) => {
  await resetMock(0, {
    plan_starters: [{ slug: "reunion", name: "TEST reunion", kind: "event", description: "", default_stops: ["cookout", "group photo"], sort_order: 1, is_active: true }],
  })
  await page.goto("/start/plan?type=event&starter=reunion")
  await expect(page.locator("#plan-title")).toHaveValue("TEST reunion", { timeout: 20_000 })
  await expectPicked(page, PRIVATE)
  await expect(because(page)).toHaveText("this is a reunion, so it starts private.")
  await shot(page, "3-reunion-starts-private")
})

test("stealing a public plan asks the copy's owner the same question", async ({ page, context, baseURL }) => {
  const made = "2026-12-24T10:00:00+00:00"
  const plan = { title: "TEST austin weekend", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, is_public: true, timezone: "America/Chicago" }
  const copy = { ...plan, id: COPY_ID, slug: "test-austin-copy", user_id: USER_ID, show_on_discover: false, stolen_from_id: SOURCE_ID, created_at: made, updated_at: made }
  await resetMock(
    0,
    {
      itineraries: [{ ...plan, id: SOURCE_ID, slug: "test-austin", user_id: "99999999-9999-4999-8999-999999999999", show_on_discover: true }, copy],
      activities: [{ id: "92929292-0000-4000-8000-0000000000aa", itinerary_id: COPY_ID, user_id: USER_ID, title: "tacos", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: "Austin, TX", description: null }],
    },
    { steal_itinerary: COPY_ID, account_is_private: false },
  )
  await signIn(context, baseURL!)
  await page.goto(`/steal/${SOURCE_ID}?again=1`)
  await page.waitForURL(new RegExp(`edit=${COPY_ID}`), { timeout: 20_000 })
  await expectPicked(page, PUBLIC)
  await expect(page.getByText("not shared yet")).toHaveCount(0)
  await shot(page, "4-stolen-copy-asks")

  await typeAddress(page, "1100 Congress Ave")
  await expectPicked(page, PRIVATE)
  await expect(because(page)).toHaveText(ADDRESS_LINE)
})

test("a plan already made keeps its setting when an address is added", async ({ page, context, baseURL }) => {
  await resetMock(0, {
    itineraries: [{ id: COPY_ID, slug: "test-made", title: "TEST made", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, is_public: true, show_on_discover: true, timezone: "America/Chicago", user_id: USER_ID }],
    activities: [{ id: "92929292-0000-4000-8000-0000000000ab", itinerary_id: COPY_ID, user_id: USER_ID, title: "tacos", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: "Austin, TX", description: null }],
  })
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?edit=${COPY_ID}`)
  await expect(page.locator("#plan-title")).toHaveValue("TEST made", { timeout: 20_000 })
  await typeAddress(page, "1100 Congress Ave")
  await expectPicked(page, PUBLIC)
  await expect(because(page)).toHaveText("")
})

test("a plan with no cover shows the gradient on discover, not a stock picture", async ({ page }) => {
  await resetMock(0, {}, {
    discover_cards: [{
      id: COPY_ID, slug: "test-no-cover", title: "TEST no cover", kind: "trip", start_date: "2027-05-02", end_date: "2027-05-05", date_tbd: false,
      location: "Austin, TX", share_precise_location: true, image_url: null, author_id: SOURCE_ID, author_name: "maya", author_username: "maya",
      author_avatar_url: null, steals: 0, saves: 0, saved: false, stop_count: 2, first_stops: ["one", "two"],
    }],
  })
  const outside: string[] = []
  page.on("request", (r) => { if (/unsplash|placeholder\.svg/.test(decodeURIComponent(r.url()))) outside.push(r.url()) })
  await page.goto("/discover")
  const card = page.locator(`[data-card-id="${COPY_ID}"]`).filter({ visible: true }).first()
  await expect(card).toBeVisible({ timeout: 20_000 })
  const painted = await card.evaluate((el) => [el, ...el.querySelectorAll("*")].some((n) => getComputedStyle(n).backgroundImage.includes("gradient")))
  expect(painted).toBe(true)
  await expect(card.locator("img")).toHaveCount(0)
  expect(outside).toEqual([])
  await shot(page, "5-no-cover-gradient")
})
