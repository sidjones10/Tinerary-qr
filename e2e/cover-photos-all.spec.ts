import { expect, test, type Locator, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 87: cover photos, up to three, and all of them show.
 *
 * A plan with three cover photos is four panels wherever its card is drawn
 * with photos: the photos in the owner's order, then the plan card. "2 of 4"
 * says there is more. On a phone a swipe moves between them; on a computer
 * ← and →, the on-screen buttons and a mouse drag do. The owner reaches the
 * 2nd and 3rd photo from the editor as well as from the trip page, and the
 * cover picked in the editor is photo 1 there.
 */

const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const id = (n: number) => `8787878${n}-0000-4000-8000-000000000000`
const pic = (label: string, color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="${color}"/><text x="20" y="400" font-size="40">${label}</text></svg>`)}`

const card = (n: number, title: string) => ({
  id: id(n),
  slug: `plan-${n}-ab12`,
  title,
  kind: n === 2 ? "event" : "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  location: "Austin, TX",
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "marcus",
  author_username: "marcus",
  author_avatar_url: null,
  steals: 0,
  saves: 0,
  saved: false,
  stop_count: 3,
  first_stops: ["first bar", "second bar", "taco truck"],
})

const COLORS = ["#d43f6f", "#2f6fd4", "#2fa35a"]
const media = (n: number, count: number) =>
  // Stored out of order: the panels follow position, not the order rows come back in.
  Array.from({ length: count }, (_, i) => count - 1 - i).map((i) => ({
    id: `7878787${n}-0000-4000-8000-00000000000${i}`,
    itinerary_id: id(n),
    kind: "photo",
    url: pic(`photo ${i + 1}`, COLORS[i]),
    position: i,
    under_review: false,
  }))

const CARDS = [card(1, "the crawl"), card(2, "bday"), card(3, "no photos here")]

async function seed() {
  await resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t" },
        { id: OWNER, name: "marcus", username: "marcus" },
      ],
      itineraries: CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true, hidden_from_discover: false, created_at: "2026-12-01T00:00:00Z" })),
      itinerary_cover_media: [...media(1, 3), ...media(2, 2)],
      user_follows: [{ follower_id: USER_ID, following_id: OWNER }],
    },
    { discover_cards: CARDS },
  )
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
  await seed()
})

const cardFor = (page: Page, title: string) => page.locator("[data-card-id]").filter({ has: page.getByRole("heading", { name: title }) }).first()
const panels = (c: Locator) => c.locator("[data-panel]")

async function expectFourInOrder(first: Locator) {
  await expect(panels(first)).toHaveCount(4)
  for (let i = 0; i < 3; i++) {
    await expect(panels(first).nth(i)).toHaveAttribute("aria-label", `photo ${i + 1} of 3`)
    await expect(panels(first).nth(i).locator("img[data-cover]")).toHaveAttribute("src", pic(`photo ${i + 1}`, COLORS[i]))
    await expect(panels(first).nth(i).locator("[data-panel-count]")).toHaveText(`${i + 1} of 4`)
  }
  await expect(panels(first).nth(3)).toHaveAttribute("aria-label", "the trip")
  await expect(panels(first).nth(3).locator("[data-panel-count]")).toHaveText("4 of 4")
}

test("discover, full screen: 3 cover photos are 4 panels in order, with \"1 of 4\"", async ({ page }) => {
  await page.goto("/discover?view=full")
  const first = cardFor(page, "the crawl")
  await expect(first).toBeVisible()
  await expectFourInOrder(first)
  await expect(panels(first).nth(0).locator("[data-panel-count]")).toBeVisible()
  // Two photos: three panels.
  await expect(panels(cardFor(page, "bday"))).toHaveCount(3)
})

test("signed in, the home page's following tab shows every cover photo too", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/")
  const first = cardFor(page, "the crawl")
  await expect(first).toBeVisible()
  await expectFourInOrder(first)
  await expect(panels(cardFor(page, "bday"))).toHaveCount(3)
})

test("moving through all four in full screen: swipe on a phone; keys, buttons and a mouse drag on a computer", async ({ page }, info) => {
  await page.goto("/discover?view=full")
  const first = cardFor(page, "the crawl")
  await expect(first).toBeVisible()
  const row = first.locator("[data-panels]")
  if (info.project.name === "phone") {
    for (let i = 1; i < 4; i++) {
      await row.evaluate((el, n) => el.scrollTo({ left: el.clientWidth * n }), i)
      await expect(panels(first).nth(i)).toBeInViewport({ ratio: 0.9 })
    }
  } else {
    await page.mouse.move(5, 5)
    // ← and →.
    await page.keyboard.press("ArrowRight")
    await expect(panels(first).nth(1)).toBeInViewport({ ratio: 0.9 })
    await page.keyboard.press("ArrowLeft")
    await expect(panels(first).nth(0)).toBeInViewport({ ratio: 0.9 })
    // The labelled buttons beside the column (story 101, page 12).
    await page.getByRole("button", { name: "next photo" }).click()
    await expect(panels(first).nth(1)).toBeInViewport({ ratio: 0.9 })
    await page.getByRole("button", { name: "previous photo" }).click()
    await expect(panels(first).nth(0)).toBeInViewport({ ratio: 0.9 })
    // A mouse drag to the left, on the photo, moves one panel on; again, and again to the plan.
    for (let i = 1; i < 4; i++) {
      const box = (await row.boundingBox())!
      const y = box.y + box.height * 0.3
      await page.mouse.move(box.x + box.width * 0.8, y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.6, y, { steps: 5 })
      await page.mouse.move(box.x + box.width * 0.4, y, { steps: 5 })
      await page.mouse.up()
      await expect(panels(first).nth(i)).toBeInViewport({ ratio: 0.9 })
    }
    // And a drag to the right goes back.
    const box = (await row.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 })
    await page.mouse.up()
    await expect(panels(first).nth(2)).toBeInViewport({ ratio: 0.9 })
    // A drag is not a click: still on discover.
    await expect(page).toHaveURL(/\/discover/)
  }
})

test.describe("the owner adds the 2nd and 3rd photo", () => {
  const TRIP = id(1)
  const PLAN_COVER = "https://example.supabase.co/storage/v1/object/public/itinerary-images/covers/crawl.jpg"
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
    "base64",
  )
  const ownTrip = async (imageUrl: string | null) => {
    await resetMock(
      0,
      {
        profiles: [{ id: USER_ID, name: "Tess", username: "tess_t" }],
        itineraries: [{ id: TRIP, slug: "the-crawl", title: "the crawl", kind: "trip", user_id: USER_ID, is_public: true, show_on_discover: true, location: "Austin, TX", image_url: imageUrl, start_date: "2027-05-02", end_date: "2027-05-05" }],
        itinerary_cover_media: [],
      },
      { set_cover_media: [], discover_cards: [{ ...CARDS[0], author_id: USER_ID }] },
    )
  }

  test("the cover picked in the editor is photo 1, so the next one is photo 2", async ({ page, context, baseURL }) => {
    await ownTrip(PLAN_COVER)
    await signIn(context, baseURL!)
    await page.route(PLAN_COVER, (route) => route.fulfill({ status: 200, contentType: "image/png", body: png, headers: { "access-control-allow-origin": "*" } }))
    await page.goto(`/cover/${TRIP}`)
    await expect(page.getByText("photo 1 · the cover")).toBeVisible()
    await expect(page.getByText("your plan's cover photo. save to use it here too.")).toBeVisible()
    await expect(page.getByText("add photo 2")).toBeVisible()
    // Add a second and save: both are cover photos now, the plan's own one first, copied into the cover folder.
    await page.locator('input[type="file"]').setInputFiles({ name: "p2.png", mimeType: "image/png", buffer: png })
    await expect(page.getByText("photo 2", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "save cover" }).click()
    await expect(page.getByRole("status").filter({ hasText: /^saved$/ })).toBeVisible()
    const { log } = await mock()
    const call = log.find((l) => l.method === "RPC" && l.table === "set_cover_media")
    expect(call?.body.p_items).toHaveLength(2)
    for (const item of call?.body.p_items ?? []) expect(item.storage_path).toMatch(new RegExp(`^${TRIP}/[0-9a-f-]+\\.jpg$`))
  })

  test("three photos: add, reorder, save; the first becomes the plan's cover", async ({ page, context, baseURL }) => {
    await ownTrip(null)
    await signIn(context, baseURL!)
    await page.goto(`/cover/${TRIP}`)
    for (let n = 1; n <= 3; n++) {
      await page.locator('input[type="file"]').setInputFiles({ name: `p${n}.png`, mimeType: "image/png", buffer: png })
      await expect(page.getByText(n === 1 ? "photo 1 · the cover" : `photo ${n}`, { exact: true })).toBeVisible()
    }
    // Three is the most: no fourth.
    await expect(page.getByText("add photo 4")).toHaveCount(0)
    await page.getByRole("button", { name: "move photo 3 up" }).click()
    await page.getByRole("button", { name: "save cover" }).click()
    await expect(page.getByRole("status").filter({ hasText: /^saved$/ })).toBeVisible()
    const { log } = await mock()
    const call = log.find((l) => l.method === "RPC" && l.table === "set_cover_media")
    expect(call?.body.p_items).toHaveLength(3)
    const cover = log.find((l) => l.method === "PATCH" && l.table === "itineraries" && l.body?.image_url)
    expect(cover?.body.image_url).toBe(call?.body.p_items[0].url)
  })

  test("the editor of a made plan links to up to 3 photos", async ({ page, context, baseURL }) => {
    await ownTrip(null)
    await signIn(context, baseURL!)
    await page.goto(`/start/plan?edit=${TRIP}`)
    const link = page.getByRole("link", { name: "add up to 3 photos for discover" })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute("href", `/cover/${TRIP}`)
  })
})
