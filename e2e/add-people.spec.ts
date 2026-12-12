import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 65: "add people" replaces "send the link". The owner's share button
 * opens one sheet: the link and "copy link", "share" where the device has a
 * share sheet, "email it", and "anyone with this link can answer. no sign-up,
 * just a first name." With no answers yet, "who's in" offers the same sheet.
 */

const TRIP_ID = "65656565-6565-4565-8565-656565656565"
const SLUG = "game-night-x9k2"
/** Story 89: the plan's share link (the stand-in makes it from the id). */
const SHARE = TRIP_ID.replace(/-/g, "")
const OTHER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const LINE = "anyone with this link can answer. no sign-up, just a first name."

function seed(ownerId: string) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OTHER, name: "DeShawn", username: "deshawn" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "game night & tacos", kind: "event", location: "Austin, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: ownerId, is_public: true,
          show_on_discover: true, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
        },
      ],
      activities: ["tacos", "games"].map((title, i) => ({
        id: `efefefef-efef-4fef-8fef-efefefefef1${i}`, itinerary_id: TRIP_ID, user_id: ownerId, title,
        start_time: `2027-03-06T0${i + 1}:30:00+00:00`, order_index: i, day: null, location: null, description: null,
      })),
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: ownerId === USER_ID ? "tester" : "DeShawn", avatar_url: null, profile_open: true }],
    },
  )
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "add people" })

async function expectSheet(page: Page) {
  const d = sheet(page)
  await expect(d).toBeVisible()
  await expect(d.getByText(`/p/${SHARE}`)).toBeVisible()
  await expect(d.getByRole("button", { name: "copy link" })).toBeVisible()
  const email = d.getByRole("link", { name: "email it" })
  await expect(email).toBeVisible()
  const href = (await email.getAttribute("href"))!
  expect(href.startsWith("mailto:?")).toBe(true)
  const q = new URLSearchParams(href.slice(8))
  expect(q.get("subject")).toBe("game night & tacos")
  expect(q.get("body")).toContain(`/p/${SHARE}`)
  await expect(d.getByText(LINE)).toBeVisible()
}

test.describe("the owner", () => {
  test.beforeEach(async ({ context, baseURL }) => signIn(context, baseURL!))

  test("the share button reads add people and opens the sheet", async ({ page }) => {
    await seed(USER_ID)
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByRole("heading", { name: "game night & tacos" })).toBeVisible()
    await expect(page.getByRole("button", { name: "copy link" }).filter({ visible: true })).toHaveCount(0)
    await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
    await expectSheet(page)
    await page.keyboard.press("Escape")
    await expect(sheet(page)).toHaveCount(0)
  })

  test("with nobody answered, who's in offers the same sheet", async ({ page }, info) => {
    await seed(USER_ID)
    await page.goto(`/p/${SLUG}`)
    const empty = page.getByRole("button", { name: "nobody yet. add people" }).filter({ visible: true })
    await expect(empty).toBeVisible()
    await empty.click()
    await expectSheet(page)
    await page.screenshot({ path: `test-results/story-65/sheet-${info.project.name}.png` })
  })

  test("at the largest text the whole sheet can be reached", async ({ page }, info) => {
    await seed(USER_ID)
    await page.goto(`/p/${SLUG}`)
    await page.waitForLoadState("networkidle")
    await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
    await expect(sheet(page)).toBeVisible()
    await largestText(page)
    const box = (await sheet(page).boundingBox())!
    const vh = page.viewportSize()!.height
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(vh + 1)
    for (const target of [sheet(page).getByRole("button", { name: "copy link" }), sheet(page).getByRole("link", { name: "email it" }), sheet(page).getByText(LINE)]) {
      await target.scrollIntoViewIfNeeded()
      await expect(target).toBeInViewport()
    }
    await page.screenshot({ path: `test-results/story-65/sheet-largest-text-${info.project.name}.png` })
  })
})

for (const signedIn of [false, true]) {
  test(`someone else's plan, ${signedIn ? "signed in" : "signed out"}: copy link, no add people`, async ({ page, context, baseURL }) => {
    if (signedIn) await signIn(context, baseURL!)
    await seed(OTHER)
    await page.goto(`/p/${SHARE}`)
    await expect(page.getByRole("heading", { name: "game night & tacos" })).toBeVisible()
    await page.waitForLoadState("networkidle")
    await expect(page.getByRole("button", { name: "copy link" }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByRole("button", { name: /add people/ }).filter({ visible: true })).toHaveCount(0)
    await expect(page.getByText("nobody yet. add people")).toHaveCount(0)
  })
}
