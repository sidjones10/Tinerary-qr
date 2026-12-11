import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 85, as revised by Sid on 11 Dec: plans that are over still show on
 * discover and explore, after the ones still to come, with "past" on the
 * card. On their owner's profile they sit under "past".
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

    // The order itself comes from the ranking in Supabase (see __tests__/discover-ranking-db.test.ts).
    test("discover shows a plan that ended last february, marked past", async ({ page }) => {
      await page.goto("/discover")
      const titles = page.getByRole("heading", { level: 2 }).filter({ hasText: /lisbon in spring|someday in marfa|mardi gras weekend/ })
      await expect(titles).toHaveCount(3)
      const past = page.locator("article", { hasText: "mardi gras weekend" }).first()
      await expect(past.getByText("past", { exact: true })).toBeAttached()
      await expect(page.locator("article", { hasText: "lisbon in spring" }).first().getByText("past", { exact: true })).toHaveCount(0)
      await largestText(page)
      await expect(titles).toHaveCount(3)
    })

    test("explore's popular places and search include plans that are over, last", async ({ page }) => {
      await page.goto("/explore")
      const places = page.locator("section[aria-labelledby='explore-places']")
      await expect(places.getByText("Lisbon")).toBeVisible()
      await expect(places.getByText("New Orleans")).toBeVisible()
      await page.goto("/explore?q=tacos")
      const titles = page.getByRole("heading", { level: 2 }).filter({ hasText: /lisbon in spring|someday in marfa|mardi gras weekend/ })
      await expect(titles.last()).toHaveText("mardi gras weekend")
      await expect(titles).toHaveCount(3)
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
