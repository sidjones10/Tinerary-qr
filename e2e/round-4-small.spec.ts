import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 95: small things from round 4.
 *
 * - The whole caption shows in the viewer, and whoever added the photo can
 *   edit it.
 * - "email it" carries a greeting, the dates, the place and one line.
 * - The owner never sees "steal this" on their own plan.
 * - Someone who opened the share link copies that same link, signed in or
 *   not, even after coming back by the readable address.
 */

const TRIP_ID = "95959595-9595-4595-8595-959595959595"
const OWNER_ID = "96969696-9696-4696-8696-969696969696"
const SLUG = "family-reunion-r95"
const SHARE = TRIP_ID.replace(/-/g, "")
const LONG = "TEST: Aunt Linda, Uncle Ray and the cousins on the porch, right before the storm rolled in and we all ran inside"

const pic = (colour: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${colour}"/></svg>`)}`

function seed(ownerId: string, role: "owner" | "group" = "group") {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Priya", username: "priya" },
        { id: OWNER_ID, name: "Denise", username: "denise" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "family reunion", kind: "trip", location: "Kerrville, TX",
          start_date: "2027-06-11", end_date: "2027-06-13", date_tbd: false, user_id: ownerId, is_public: true,
          show_on_discover: true, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
        },
      ],
      activities: [
        { id: "r95a1", itinerary_id: TRIP_ID, user_id: ownerId, title: "check in", day: 1, order_index: 0, start_time: "2027-06-11T20:00:00Z" },
      ],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "Denise", avatar_url: null, profile_open: true }],
      trip_whos_in: [{ first_name: "Denise", response: "going" }],
      trip_extras: {
        role,
        you: USER_ID,
        on_discover: true,
        photos_public: true,
        currency: "USD",
        on: { photos: true, packing: false, expenses: false, comments: false },
        photos: [{ id: "r95p1", url: pic("#f43f5e"), caption: LONG, by: "Priya", day: 1, can_remove: true, can_edit: true }],
      },
    },
  )
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

const viewer = (page: Page) => page.getByRole("dialog", { name: /photo/ })

test("the whole caption shows in the viewer, and whoever added the photo can edit it", async ({ page, context, baseURL }, info) => {
  await signIn(context, baseURL!)
  await seed(OWNER_ID)
  await page.goto(`/p/${SHARE}`)
  await expect(page.getByRole("heading", { name: "extras" })).toBeVisible()
  await page.getByRole("button", { name: /^open photo: TEST: Aunt Linda/ }).click()
  const v = viewer(page)
  const caption = v.getByText(LONG, { exact: true })
  await expect(caption).toBeVisible()
  // Not clipped: the paragraph is as tall as its text needs.
  expect(await caption.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await expect(v.getByRole("button", { name: "edit caption" })).toBeVisible()
  await page.screenshot({ path: `test-results/story-95/caption-${info.project.name}.png` })
  await largestText(page)
  // The caption area scrolls; the button is always reachable.
  await v.getByRole("button", { name: "edit caption" }).scrollIntoViewIfNeeded()
  await expect(v.getByRole("button", { name: "edit caption" })).toBeInViewport()
  await page.screenshot({ path: `test-results/story-95/caption-largest-text-${info.project.name}.png` })
})

test("email it is a short note with the dates, the place and one line", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed(USER_ID, "owner")
  await page.goto(`/p/${SLUG}`)
  await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
  const sheet = page.getByRole("dialog", { name: "add people" })
  const href = (await sheet.getByRole("link", { name: "email it" }).getAttribute("href"))!
  const body = new URLSearchParams(href.slice("mailto:?".length)).get("body")!
  expect(body.split("\n")).toEqual([
    "hi!",
    "",
    "family reunion",
    expect.stringMatching(/jun 11.*jun 13/),
    "Kerrville, TX",
    "",
    "tap the link and say if you’re in. no sign-up.",
    `${baseURL}/p/${SHARE}`,
  ])
})

test("the owner never sees steal on their own plan", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed(USER_ID, "owner")
  // Count every frame the page draws, from the first HTML on.
  await page.addInitScript(() => {
    ;(window as unknown as { sawSteal: boolean }).sawSteal = false
    const look = () => {
      if (/steal this/.test(document.body?.innerText ?? "")) (window as unknown as { sawSteal: boolean }).sawSteal = true
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(/you made this/).filter({ visible: true }).first()).toBeVisible()
  await page.waitForLoadState("networkidle")
  expect(await page.evaluate(() => (window as unknown as { sawSteal: boolean }).sawSteal)).toBe(false)
})

for (const signedIn of [false, true]) {
  test(`someone on the plan, ${signedIn ? "signed in" : "signed out"}, copies the share link`, async ({ page, context, baseURL }, info) => {
    if (signedIn) await signIn(context, baseURL!)
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! })
    await seed(OWNER_ID)
    await page.goto(`/p/${SHARE}`)
    await expect(page.getByRole("heading", { name: "family reunion" })).toBeVisible()
    await page.waitForLoadState("networkidle")
    const copy = page.getByRole("button", { name: "copy link" }).filter({ visible: true }).first()
    await expect(copy).toBeEnabled()
    await copy.click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/p/${SHARE}`)
    if (!signedIn) await page.screenshot({ path: `test-results/story-95/guest-copy-link-${info.project.name}.png` })

    // Back later by the readable address: still the share link.
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByRole("heading", { name: "family reunion" })).toBeVisible()
    await page.waitForLoadState("networkidle")
    await page.evaluate(() => navigator.clipboard.writeText(""))
    await page.getByRole("button", { name: "copy link" }).filter({ visible: true }).first().click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/p/${SHARE}`)
  })
}

test("a visitor who found the plan copies its readable address", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! })
  await seed(OWNER_ID)
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByRole("heading", { name: "family reunion" })).toBeVisible()
  await page.waitForLoadState("networkidle")
  await page.getByRole("button", { name: "copy link" }).filter({ visible: true }).first().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/p/${SLUG}`)
})
