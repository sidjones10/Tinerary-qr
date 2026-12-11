import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 78: every dangerous admin button says what it will do.
 *
 * Runs against the stand-in backend only. Each confirm names the target,
 * lists what changes, says whether it can be undone, and for deletes keeps
 * the button off until the username or title is typed. "make private" is
 * gone; "hide from discover" needs a reason and the owner sees it.
 */

const MAYA = "78787878-0000-4000-8000-000000000001"
const OLA = "78787878-0000-4000-8000-000000000002"
const TRIP = "78787878-0000-4000-8000-0000000000a1"
const MINE = "78787878-0000-4000-8000-0000000000a2"

const PEOPLE = [
  { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin", created_at: "2026-01-01" },
  { id: MAYA, name: "Maya", username: "maya_r", email: "maya@example.com", is_admin: false, role: "user", bio: "hi there", created_at: "2026-02-01" },
  { id: OLA, name: "Ola", username: "ola", email: "ola@example.com", is_admin: true, role: "admin", created_at: "2026-03-01" },
]

function seed() {
  return resetMock(0, {
    profiles: PEOPLE.map((p) => ({ ...p })),
    // The users page reads the admin-only view of profiles.
    admin_profiles: PEOPLE.map((p) => ({ ...p })),
    itineraries: [
      { id: TRIP, slug: "austin-weekend", title: "Austin Weekend", kind: "trip", user_id: MAYA, is_public: true, show_on_discover: true, is_featured: true, location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-07", created_at: "2026-11-01" },
    ],
    activities: [
      { id: "78787878-0000-4000-8000-0000000000b1", itinerary_id: TRIP, title: "tacos", order_index: 0 },
      { id: "78787878-0000-4000-8000-0000000000b2", itinerary_id: TRIP, title: "barton springs", order_index: 1 },
    ],
    comments: [{ id: "78787878-0000-4000-8000-0000000000c1", itinerary_id: TRIP, user_id: MAYA, content: "yes" }],
  })
}

/** Every piece of text at twice its size (a phone's largest text setting), as in header-fits.spec.ts. */
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })

async function openUserMenu(page: Page, username: string) {
  const row = page.getByRole("row").filter({ hasText: `@${username}` })
  await row.getByRole("button", { name: "User actions" }).click()
}

test.beforeEach(async ({ context, baseURL }) => {
  await seed()
  await signIn(context, baseURL!)
})

test("make admin shows only for people who aren't admins, remove admin for those who are, neither for yourself", async ({ page }) => {
  await page.goto("/admin/users")
  await openUserMenu(page, "maya_r")
  await expect(page.getByRole("menuitem", { name: "make admin" })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "remove admin" })).toHaveCount(0)
  await page.keyboard.press("Escape")

  await openUserMenu(page, "ola")
  await expect(page.getByRole("menuitem", { name: "remove admin" })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "make admin" })).toHaveCount(0)
  await page.keyboard.press("Escape")

  await openUserMenu(page, "tess_t")
  await expect(page.getByRole("menuitem", { name: /admin/ })).toHaveCount(0)
  await expect(page.getByRole("menuitem", { name: /delete user/ })).toHaveCount(0)
  await page.keyboard.press("Escape")

  await openUserMenu(page, "maya_r")
  await page.getByRole("menuitem", { name: "make admin" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("make @maya_r an admin?")
  await expect(dialog).toContainText("you can undo this")
  await dialog.getByRole("button", { name: "make admin" }).click()
  await expect(dialog).toBeHidden()
  const { tables } = await mock()
  expect(tables.profiles.find((p: any) => p.id === MAYA)).toMatchObject({ is_admin: true, role: "admin" })
})

test("delete user names them, says what goes with real counts, and stays off until the username is typed", async ({ page }) => {
  await page.goto("/admin/users")
  await openUserMenu(page, "maya_r")
  await page.getByRole("menuitem", { name: /delete user/ }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("delete @maya_r for good?")
  await expect(dialog).toContainText("1 trip or event they made")
  await expect(dialog).toContainText("1 comment they wrote")
  await expect(dialog).toContainText("this can't be undone")
  const go = dialog.getByRole("button", { name: "delete for good" })
  await expect(go).toBeDisabled()
  await dialog.getByLabel(/to confirm/).fill("maya")
  await expect(go).toBeDisabled()
  await dialog.getByLabel(/to confirm/).fill("maya_r")
  await expect(go).toBeEnabled()
  await dialog.getByRole("button", { name: "cancel" }).click()
  const { tables } = await mock()
  expect(tables.profiles.find((p: any) => p.id === MAYA)).toBeTruthy()
})

test("reset account deletes what they made only after the username is typed, and keeps their sign-in and name", async ({ page }) => {
  await page.goto("/admin/users")
  await openUserMenu(page, "maya_r")
  await page.getByRole("menuitem", { name: /reset account/ }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("reset @maya_r's account?")
  await expect(dialog).toContainText("their sign-in, email, name and username")
  await dialog.getByLabel(/to confirm/).fill("maya_r")
  await dialog.getByRole("button", { name: "reset account" }).click()
  await expect(dialog).toBeHidden()
  const { tables } = await mock()
  expect(tables.itineraries.find((t: any) => t.id === TRIP)).toBeUndefined()
  expect(tables.profiles.find((p: any) => p.id === MAYA)).toMatchObject({ name: "Maya", username: "maya_r", bio: null })
})

test("trips: no make private; hide from discover needs a reason, keeps public, and can be undone", async ({ page }, info) => {
  await page.goto("/admin/itineraries")
  const row = page.getByRole("row").filter({ hasText: "Austin Weekend" })
  await row.getByRole("button").last().click()
  await expect(page.getByRole("menuitem", { name: /make private|make public/i })).toHaveCount(0)
  await page.getByRole("menuitem", { name: /hide from discover/ }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText('hide "Austin Weekend" from discover?')
  await expect(dialog).toContainText("the owner's own public or private setting")
  await expect(dialog).toContainText("you can undo this")
  const go = dialog.getByRole("button", { name: "hide from discover" })
  await expect(go).toBeDisabled()
  await dialog.getByLabel(/reason/).fill("Spam links in the stops")
  if (info.project.name === "phone") {
    await largestText(page)
    await page.screenshot({ path: test.info().outputPath("hide-dialog-largest-375.png") })
    // Nothing runs off the side, and the button can still be reached by scrolling the dialog.
    const overflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await go.scrollIntoViewIfNeeded()
    await expect(go).toBeInViewport()
  }
  await go.click()
  await expect(dialog).toBeHidden()

  let { tables } = await mock()
  expect(tables.itineraries[0]).toMatchObject({ hidden_from_discover: true, is_public: true, show_on_discover: true, is_featured: false })
  expect(tables.discover_hides[0]).toMatchObject({ itinerary_id: TRIP, reason: "Spam links in the stops", hidden_by: USER_ID })

  await page.reload()
  await expect(page.getByRole("row").filter({ hasText: "Austin Weekend" })).toContainText("hidden from discover")
  await page.getByRole("row").filter({ hasText: "Austin Weekend" }).getByRole("button").last().click()
  await page.getByRole("menuitem", { name: "unhide on discover" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "unhide" }).click()
  await expect(page.getByRole("dialog")).toBeHidden()
  ;({ tables } = await mock())
  expect(tables.itineraries[0].hidden_from_discover).toBe(false)
  expect(tables.discover_hides[0].unhidden_by).toBe(USER_ID)
})

test("trip delete lists what is on it and needs the title typed", async ({ page }) => {
  await page.goto("/admin/itineraries")
  await page.getByRole("row").filter({ hasText: "Austin Weekend" }).getByRole("button").last().click()
  await page.getByRole("menuitem", { name: /delete/ }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText('delete "Austin Weekend" for good?')
  await expect(dialog).toContainText("2 stops")
  await expect(dialog).toContainText("1 comment")
  const go = dialog.getByRole("button", { name: "delete for good" })
  await dialog.getByLabel(/to confirm/).fill("austin")
  await expect(go).toBeDisabled()
  await dialog.getByLabel(/to confirm/).fill("austin weekend")
  await go.click()
  await expect(dialog).toBeHidden()
  const { tables } = await mock()
  expect(tables.itineraries).toHaveLength(0)
})

test("settings: no save-all, and the view-as switch explains itself and asks first", async ({ page }) => {
  await page.goto("/admin/settings")
  await expect(page.getByRole("button", { name: /save changes/i })).toHaveCount(0)
  await expect(page.getByText("this changes only your own admin account")).toBeVisible()
  await page.getByRole("button", { name: /creator/i }).first().click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("view the site as a creator account?")
  await expect(dialog).toContainText("every other person's account")
  await dialog.getByRole("button", { name: "cancel" }).click()
})

test("the owner sees the reason on their own plan", async ({ page }) => {
  await mock({
    seed: {
      itineraries: [
        { id: MINE, slug: "girls-night", title: "Girls Night", kind: "event", user_id: USER_ID, is_public: true, show_on_discover: true, hidden_from_discover: true, location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", timezone: "America/Chicago" },
      ],
      activities: [{ id: "78787878-0000-4000-8000-0000000000b9", itinerary_id: MINE, title: "dinner", order_index: 0 }],
      discover_hides: [{ id: "78787878-0000-4000-8000-0000000000d1", itinerary_id: MINE, reason: "Photos From Someone Else's Party", hidden_by: OLA, unhidden_at: null }],
    },
    rpc: { resolve_trip_slug: MINE, trip_exists: true, trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }] },
  })
  await page.goto("/p/girls-night")
  const note = page.locator("[data-hidden-from-discover]")
  await expect(note).toBeVisible()
  await expect(note).toContainText("hidden from discover")
  // The reason shows exactly as the admin typed it.
  await expect(note).toContainText("Photos From Someone Else's Party")
})
