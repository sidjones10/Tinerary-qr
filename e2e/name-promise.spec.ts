import { expect, test } from "@playwright/test"
import { mock, resetMock } from "./helpers"

/**
 * Story 58: say who sees your name, right at the name box.
 *
 * A guest is told, directly under the first-name box, that anyone with the
 * plan's link can see their name (story 103's words). And it is true: since
 * story 91 names go to the owner
 * and people holding the plan's share link, once they answer "i'm in" or
 * "maybe" (story 69, migration 137); anyone who finds the plan by its
 * readable address sees no names at all. Names are not in the page's first
 * HTML or its link preview either.
 */

const TRIP_ID = "abababab-abab-4bab-8bab-abababababab"
const OWNER_ID = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const SLUG = "tacos-friday-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const GUESTS = ["Zofia", "Quentin", "Xiomara"]

function seed() {
  return resetMock(
    0,
    {
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "tacos friday", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: OWNER_ID, is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago" },
      ],
      activities: [{ id: "efefefef-efef-4fef-8fef-efefefefefef", itinerary_id: TRIP_ID, user_id: OWNER_ID, title: "tacos", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: null, description: null }],
      guest_rsvps: [
        { itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000001", first_name: GUESTS[0], response: "going", joined_via: "share_link" },
        { itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000002", first_name: GUESTS[1], response: "going", joined_via: "share_link" },
        { itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000003", first_name: GUESTS[2], response: "maybe", joined_via: "share_link" },
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "sam", avatar_url: null, profile_open: true }] },
  )
}

test.beforeEach(seed)

test("the line sits directly under the name box, and the old line stays above it", async ({ page }) => {
  await page.goto(`/p/${SHARE_LINK}`)
  const above = page.getByText("no sign-up. just a first name.").filter({ visible: true })
  await expect(above).toBeVisible()
  await page.getByRole("button", { name: "i’m in" }).filter({ visible: true }).click()
  const box = page.getByLabel("your first name").filter({ visible: true })
  const promise = page.getByText("anyone with this plan’s link can see your name.", { exact: true }).filter({ visible: true })
  await expect(box).toBeVisible()
  await expect(promise).toBeVisible()

  const [a, b, p] = await Promise.all([above.boundingBox(), box.boundingBox(), promise.boundingBox()])
  // Above the box, the box, then the promise straight under it with nothing in between.
  expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y)
  expect(p!.y).toBeGreaterThanOrEqual(b!.y + b!.height)
  expect(p!.y - (b!.y + b!.height)).toBeLessThan(16)
  // Fully on the screen, and read out with the box.
  const width = page.viewportSize()!.width
  expect(p!.x).toBeGreaterThanOrEqual(0)
  expect(p!.x + p!.width).toBeLessThanOrEqual(width)
  const described = await box.getAttribute("aria-describedby")
  expect(described?.split(" ")).toContain(await promise.getAttribute("id"))
})

test("story 91: a visitor from the readable address gets no names and no counts", async ({ page }) => {
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("tacos", { exact: true }).first()).toBeVisible()
  await expect.poll(async () => (await mock()).log.filter((l: any) => l.table === "plan_access").length).toBeGreaterThan(0)
  await expect(page.getByRole("heading", { name: "who’s in" })).toHaveCount(0)
  const html = await page.content()
  for (const name of GUESTS) expect(html).not.toContain(name)
})

test("someone who opened the share link sees counts, then who else is in once they answer (story 69)", async ({ page }) => {
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText("names show once you’re in or a maybe.").filter({ visible: true })).toBeVisible()
  for (const name of GUESTS) expect(await page.content()).not.toContain(name)
  await page.getByRole("button", { name: "i’m in" }).filter({ visible: true }).click()
  await page.getByLabel("your first name").filter({ visible: true }).fill("Riley")
  await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
  await expect(page.getByText("you’re in, Riley").filter({ visible: true })).toBeVisible()
  for (const name of GUESTS) await expect(page.getByText(new RegExp(name)).first()).toBeVisible()
  // Their own name went to the plan and nowhere else.
  const { tables } = await mock()
  expect(tables.guest_rsvps.filter((r: any) => r.first_name === "Riley")).toHaveLength(1)
})

test("the link preview and the first HTML never name a guest", async ({ request }) => {
  const html = await (await request.get(`/p/${SLUG}`)).text()
  for (const name of GUESTS) expect(html).not.toContain(name)
  expect(html).toContain('property="og:title"')
  const image = await request.get(`/api/og/trip/${TRIP_ID}`)
  expect(image.status()).toBe(200)
})

test("discover lists the plan without naming a guest", async ({ page }) => {
  await page.goto("/discover")
  await page.waitForLoadState("networkidle")
  const html = await page.content()
  for (const name of GUESTS) expect(html).not.toContain(name)
})
