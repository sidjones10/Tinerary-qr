import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 103: the words about who sees what are true.
 *
 * Anyone with a plan's link sees its addresses, notes and who's in. The
 * add-people sheet says so under the link, the answer form says anyone with
 * the link can see your name, the editor says who sees each address and
 * note, and the owner of a private plan can switch stealing off. A stolen
 * copy says what was left behind.
 */

const TRIP_ID = "10310310-3103-4103-8103-103103103103"
const COPY_ID = "10310310-3103-4103-8103-c0c0c0c0c0c0"
const SLUG = "mayas-30th-x7q2"
const SHARE = TRIP_ID.replace(/-/g, "")
const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const SHEET_LINE = "anyone with this link sees the addresses, notes and who’s in. send it only to people you’d tell in person."
const NAME_LINE = "anyone with this plan’s link can see your name."

function seed({ owner = OWNER, allowSteal = true }: { owner?: string; allowSteal?: boolean } = {}) {
  const stops = (itinerary: string, user: string) =>
    ["drinks at maya’s", "tacos"].map((title, i) => ({
      id: `${itinerary.slice(0, -2)}${i}${i}`, itinerary_id: itinerary, user_id: user, title,
      start_time: `2027-03-06T0${i + 1}:30:00+00:00`, order_index: i, day: null, location: "San Antonio, TX", description: null,
    }))
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OWNER, name: "Maya", username: "maya" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "maya’s 30th", kind: "event", location: "San Antonio, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: owner, is_public: true,
          show_on_discover: false, allow_link_steal: allowSteal, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
        },
        // What steal_itinerary hands back: the thief's own private copy.
        {
          id: COPY_ID, slug: "mayas-30th-copy-k3m9", title: "maya’s 30th", kind: "event", location: "San Antonio, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: USER_ID, is_public: false,
          show_on_discover: false, stolen_from_id: TRIP_ID, timezone: "America/Chicago",
        },
      ],
      activities: [...stops(TRIP_ID, owner), ...stops(COPY_ID, USER_ID)],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: owner === USER_ID ? "tester" : "Maya", avatar_url: null, profile_open: true }],
      steal_itinerary: COPY_ID,
    },
  )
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

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-103", { recursive: true })
  await page.screenshot({ path: `test-results/story-103/${name}-${test.info().project.name}.png`, fullPage: true })
}

async function fits(page: Page, text: string) {
  const line = page.getByText(text, { exact: true }).filter({ visible: true }).first()
  await expect(line).toBeVisible()
  const box = (await line.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
}

test.describe("the owner, signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => signIn(context, baseURL!))

  test("the add people sheet says what the link shows, right under the link", async ({ page }) => {
    await seed({ owner: USER_ID })
    await page.goto(`/p/${SLUG}`)
    await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
    const sheet = page.getByRole("dialog", { name: "add people" })
    await expect(sheet.getByText(`/p/${SHARE}`)).toBeVisible()
    const line = sheet.getByText(SHEET_LINE)
    await expect(line).toBeVisible()
    const [link, said, copy] = await Promise.all([
      sheet.getByText(`/p/${SHARE}`).boundingBox(),
      line.boundingBox(),
      sheet.getByRole("button", { name: "copy link" }).boundingBox(),
    ])
    expect(said!.y).toBeGreaterThan(link!.y)
    expect(said!.y).toBeLessThan(copy!.y)
    await shot(page, "add-people")
    await largestText(page)
    await fits(page, SHEET_LINE)
    await shot(page, "add-people-largest-text")
  })

  test("a private plan has the steal switch, on by default, and switching it off is saved", async ({ page }) => {
    await seed({ owner: USER_ID })
    await page.goto(`/p/${SLUG}`)
    const toggle = page.getByRole("switch", { name: "let people with the link steal this" }).filter({ visible: true })
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await expect.poll(async () => (await mock()).tables.itineraries.find((t: { id: string }) => t.id === TRIP_ID).allow_link_steal).toBe(false)
    await shot(page, "steal-switch")
    await largestText(page)
    await shot(page, "steal-switch-largest-text")
  })

  test("a stolen copy says addresses and notes weren't copied, and the editor says who sees each address", async ({ page }) => {
    await seed()
    await page.goto(`/steal/${TRIP_ID}?again=1`)
    await page.waitForURL(new RegExp(`edit=${COPY_ID}`), { timeout: 20_000 })
    await expect(page.getByText(/addresses and notes weren’t copied\./).first()).toBeVisible()
    await page.getByRole("button", { name: /details for stop 1/ }).click()
    await fits(page, "anyone with your link sees this.")
    await shot(page, "stolen-copy")
    await largestText(page)
    await shot(page, "stolen-copy-largest-text")
  })

  test("when the owner switched stealing off, the steal page says so", async ({ page }) => {
    await seed({ allowSteal: false })
    await mock({ rpc: { steal_itinerary: { __error: { code: "42501", hint: "steal_off", message: "The owner turned off stealing for this plan." } } } })
    await page.goto(`/steal/${TRIP_ID}?again=1`)
    await expect(page.getByRole("alert").filter({ hasText: "the owner turned off stealing for this one." })).toBeVisible()
  })
})

test.describe("a visitor holding the link, signed out", () => {
  test("is told under the name box that anyone with the link can see their name", async ({ page }) => {
    await seed()
    await page.goto(`/p/${SHARE}`)
    await page.getByRole("button", { name: "i’m in" }).filter({ visible: true }).first().click()
    await fits(page, NAME_LINE)
    await shot(page, "name-line")
    await largestText(page)
    await fits(page, NAME_LINE)
    await shot(page, "name-line-largest-text")
  })

  test("gets steal this event, unless the owner switched it off", async ({ page }) => {
    await seed()
    await page.goto(`/p/${SHARE}`)
    await expect(page.getByRole("link", { name: "steal this event" }).filter({ visible: true }).first()).toBeVisible()

    await seed({ allowSteal: false })
    await page.goto(`/p/${SHARE}`)
    await expect(page.getByRole("heading", { name: "maya’s 30th" })).toBeVisible()
    await expect(page.getByRole("link", { name: /steal this/ }).filter({ visible: true })).toHaveCount(0)
    await shot(page, "steal-off-visitor")
  })
})
