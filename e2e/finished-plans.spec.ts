import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 85: discover and explore leave out plans that are over. A plan shows
 * when its end date is today or later, or it has no date. Nothing is
 * deleted: past plans stay on their owner's profile, under "past".
 */

const OWNER = "85858585-8585-4858-8858-858585858585"
const PAST = "85000000-0000-4000-8000-000000000001"
const NEXT = "85000000-0000-4000-8000-000000000002"
const UNDATED = "85000000-0000-4000-8000-000000000003"

const card = (id: string, title: string, location: string, start: string | null, end: string | null) => ({
  id,
  slug: `${title.replace(/ /g, "-")}-ab12`,
  title,
  kind: "trip",
  start_date: start,
  end_date: end,
  date_tbd: false,
  location,
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "Maya",
  author_username: "maya",
  author_avatar_url: null,
  steals: 0,
  saves: 0,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})

const CARDS = [
  card(PAST, "mardi gras weekend", "New Orleans, LA", "2026-02-04", "2026-02-06"),
  card(NEXT, "lisbon in spring", "Lisbon, Portugal", "2027-04-02", "2027-04-06"),
  card(UNDATED, "someday in marfa", "Marfa, TX", null, null),
]

function seed() {
  const row = (c: (typeof CARDS)[number]) => ({
    id: c.id, slug: c.slug, title: c.title, kind: c.kind, location: c.location, start_date: c.start_date,
    end_date: c.end_date, date_tbd: false, user_id: OWNER, is_public: true, show_on_discover: true,
    share_precise_location: true, is_template: false, created_at: "2026-01-01T00:00:00Z",
  })
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OWNER, name: "Maya", username: "maya" },
      ],
      itineraries: CARDS.map(row),
      activities: CARDS.flatMap((c) =>
        ["tacos", "museum", "bar"].map((title, i) => ({
          id: `${c.id.slice(0, 34)}${i}${i}`, itinerary_id: c.id, user_id: OWNER, title, order_index: i,
        })),
      ),
      itinerary_categories: [],
    },
    { discover_cards: CARDS },
  )
}

async function largestText(page: Page) {
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? "signed in" : "signed out", () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await seed()
      if (signedIn) await signIn(context, baseURL!)
    })

    test("discover leaves out a plan that ended last february", async ({ page }) => {
      await page.goto("/discover")
      await expect(page.getByText("lisbon in spring").first()).toBeVisible()
      await expect(page.getByText("someday in marfa").first()).toBeVisible()
      await expect(page.getByText("mardi gras weekend")).toHaveCount(0)
      await largestText(page)
      await expect(page.getByText("lisbon in spring").first()).toBeVisible()
      await expect(page.getByText("mardi gras weekend")).toHaveCount(0)
    })

    test("explore's popular places and search only see plans that are not over", async ({ page }) => {
      await page.goto("/explore")
      const places = page.locator("section[aria-labelledby='explore-places']")
      await expect(places.getByText("Lisbon")).toBeVisible()
      await expect(places.getByText("New Orleans")).toHaveCount(0)
      await page.goto("/explore?q=tacos")
      await expect(page.getByText("lisbon in spring").first()).toBeVisible()
      await expect(page.getByText("mardi gras weekend")).toHaveCount(0)
    })

    test("the owner's profile keeps the past plan, under past", async ({ page }) => {
      await page.goto(`/user/${OWNER}`)
      await expect(page.getByText("lisbon in spring").first()).toBeVisible()
      await expect(page.getByRole("heading", { name: "past", exact: true })).toBeVisible()
      const past = page.getByRole("list", { name: "past trips" })
      await expect(past.getByText("mardi gras weekend")).toBeVisible()
    })
  })
}
