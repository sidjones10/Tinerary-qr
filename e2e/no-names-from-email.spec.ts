import { expect, test, type Page } from "@playwright/test"
import { mock, openEmailedLink, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 70: a name is never built from an email address.
 *
 * - A new account is asked "what should your friends call you?" before the
 *   link is shown. One field, one button, no "skip".
 * - Someone signed in whose name was made from their email is asked at once.
 * - Until a name exists, friends see "someone", never the email handle.
 * Each test runs at 375px and on desktop.
 */

const QUESTION = "what should your friends call you?"

let visitor = 0
test.beforeEach(async ({ context }) => {
  await resetMock()
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${visitor}` })
})

async function sendAsNewPerson(page: Page, email: string): Promise<void> {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("dani's birthday")
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("dinner at loro")
  await page.locator("#plan-title").focus()
  await page.getByRole("button", { name: "add people" }).click()
  await page.getByLabel("email").fill(email)
  await page.getByRole("button", { name: "add people" }).click()
  // Story 94: the new account is signed in only from its emailed link.
  await openEmailedLink(page, email)
}

test("a new account names itself before the link is shown, and there is no skip", async ({ page }) => {
  await sendAsNewPerson(page, "qa-test-dani@example.com")

  const box = page.getByLabel(QUESTION)
  await expect(box).toBeVisible({ timeout: 20_000 })
  // The keyboard is open: the box has the focus.
  await expect(box).toBeFocused()
  await expect(page.getByRole("button", { name: /skip/i })).toHaveCount(0)
  await expect(page.locator("input:visible")).toHaveCount(1)
  // No link on the screen, or anywhere in the page, yet.
  const made = (await mock()).tables.itineraries ?? []
  expect(made).toHaveLength(1)
  const html = await page.content()
  expect(html).not.toMatch(/\/(p|event)\//)
  await expect(page.getByRole("heading", { name: "add your people" })).toHaveCount(0)

  // Nothing made from the address is on the profile meanwhile.
  const profile = ((await mock()).tables.profiles ?? []).find((p) => p.email === "qa-test-dani@example.com")
  expect(profile?.name ?? null).toBeNull()
  expect(profile?.username ?? null).toBeNull()

  // It is required: an empty answer keeps the question up and says so.
  await page.getByRole("button", { name: "save", exact: true }).click()
  await expect(page.locator("#own-name-error")).toHaveText("type the name your friends know you by.")
  await expect(page.getByRole("heading", { name: "add your people" })).toHaveCount(0)

  // Kept exactly as typed.
  await box.fill("Dani O'Neil")
  await page.getByRole("button", { name: "save", exact: true }).click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible()
  await expect(page.getByText(/\/(p|event)\//).filter({ visible: true }).first()).toBeVisible()
  const saved = ((await mock()).tables.profiles ?? []).find((p) => p.email === "qa-test-dani@example.com")
  expect(saved?.name).toBe("Dani O'Neil")

  // Asked once: coming back does not ask again.
  await page.reload()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible()
  await expect(page.getByLabel(QUESTION)).toHaveCount(0)
})

test("someone signed in whose name came from their email is asked for one", async ({ page, context, baseURL }) => {
  // An account made before story 70: its name is the email handle.
  await resetMock(0, {
    profiles: [{ id: USER_ID, email: "tester@example.com", name: "tester", username: "tester_11111111" }],
    my_profile: [{ id: USER_ID, email: "tester@example.com", name: "tester", tos_accepted_at: "2026-01-01", privacy_policy_accepted_at: "2026-01-01", date_of_birth: "1999-01-01", account_type: "standard" }],
  })
  await signIn(context, baseURL!)
  await page.goto("/discover")

  const dialog = page.getByRole("dialog", { name: QUESTION })
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await expect(dialog.getByRole("button")).toHaveCount(1)
  await expect(dialog.getByLabel(QUESTION)).toBeFocused()
  // Fits on the screen at the largest text size.
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
  const box = await dialog.getByRole("button", { name: "save", exact: true }).boundingBox()
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height)

  await dialog.getByLabel(QUESTION).fill("Tess")
  await dialog.getByRole("button", { name: "save", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(((await mock()).tables.profiles ?? []).find((p) => p.id === USER_ID)?.name).toBe("Tess")
})

test("someone with a name of their own is not asked", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/discover")
  await page.waitForLoadState("networkidle")
  await expect(page.getByLabel(QUESTION)).toHaveCount(0)
})

test("a plan whose maker has no name yet says \"made by someone\", logged out", async ({ page }) => {
  const TRIP = "abababab-abab-4bab-8bab-abababababab"
  const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
  await resetMock(
    0,
    {
      itineraries: [{ id: TRIP, slug: "tacos-friday-ab12", title: "tacos friday", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: OWNER, is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago" }],
      activities: [{ id: "efefefef-efef-4fef-8fef-efefefefefef", itinerary_id: TRIP, user_id: OWNER, title: "tacos", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: null, description: null }],
    },
    { resolve_trip_slug: TRIP, trip_exists: true, trip_owner_card: [{ name: null, avatar_url: null, profile_open: true }] },
  )
  await page.goto("/p/tacos-friday-ab12")
  await expect(page.getByText("someone", { exact: true }).filter({ visible: true }).first()).toBeVisible()
  const html = await page.content()
  expect(html).not.toContain("Anonymous")
  expect(html).not.toContain("tinerary traveler")
})
