import { expect, test } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 53: private links cannot be guessed.
 *
 * A private trip opens from its random link and from nothing else. A public
 * trip keeps its readable link. An address that keeps trying links that lead
 * nowhere is turned away. Each test runs at 375px and on desktop.
 */

const OWNER_ID = "33333333-3333-4333-8333-333333333333"
const PRIVATE_ID = "55555555-5555-4555-8555-555555555555"
const PUBLIC_ID = "66666666-6666-4666-8666-666666666666"
const TOKEN = "3f0c9a1e5b7d4c2a8e6f0b1d2c3a4e5f"

function seed(ownerId: string = OWNER_ID) {
  const trip = (id: string, title: string, slug: string, listed: boolean, link_token: string | null) => ({
    id,
    slug,
    link_token,
    title,
    kind: "event",
    location: "Austin, TX",
    start_date: "2027-03-05",
    end_date: "2027-03-05",
    date_tbd: false,
    user_id: ownerId,
    is_public: true,
    show_on_discover: listed,
    share_precise_location: true,
    timezone: "America/Chicago",
  })
  return resetMock(
    0,
    {
      itineraries: [trip(PRIVATE_ID, "weekend away", TOKEN, false, TOKEN), trip(PUBLIC_ID, "austin weekend", "austin-weekend", true, null)],
      activities: [
        { id: "77777777-7777-4777-8777-777777777771", itinerary_id: PRIVATE_ID, user_id: ownerId, title: "secret dinner", start_time: null, order_index: 1, day: null, location: null, description: null },
        { id: "77777777-7777-4777-8777-777777777772", itinerary_id: PUBLIC_ID, user_id: ownerId, title: "coffee", start_time: null, order_index: 1, day: null, location: null, description: null },
      ],
    },
    { trip_exists: true, trip_owner_card: [{ name: "sam", avatar_url: null, profile_open: true }] },
  )
}

// Each test is its own visitor, so one test's wrong guesses are not counted against the next.
let visitor = 0
test.beforeEach(async ({ context }) => {
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-real-ip": `203.0.113.${visitor}` })
})

for (const who of ["signed out", "signed in"] as const) {
  test.describe(who, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await seed()
      if (who === "signed in") await signIn(context, baseURL!)
    })

    test("a private trip does not open from its title", async ({ page }) => {
      const res = await page.goto("/p/weekend-away")
      expect(res?.status()).toBe(404)
      await expect(page.getByRole("heading", { name: /we can.t find that trip/ })).toBeVisible()
      await expect(page.getByText("secret dinner")).toHaveCount(0)
    })

    test("a private trip opens from its random link", async ({ page }) => {
      const res = await page.goto(`/p/${TOKEN}`)
      expect(res?.status()).toBe(200)
      await expect(page.getByText("secret dinner").first()).toBeVisible()
      expect(new URL(page.url()).pathname).toBe(`/p/${TOKEN}`)
    })

    test("the old id address of a private trip leads to its random link, not a readable one", async ({ page }) => {
      await page.goto(`/event/${PRIVATE_ID}`)
      await expect(page.getByText("secret dinner").first()).toBeVisible()
      expect(new URL(page.url()).pathname).toBe(`/p/${TOKEN}`)
    })

    test("a public trip keeps its readable link", async ({ page }) => {
      const res = await page.goto("/p/austin-weekend")
      expect(res?.status()).toBe(200)
      await expect(page.getByText("coffee").first()).toBeVisible()
    })

    test("twenty wrong links, then every link is refused for that address", async ({ request, page }) => {
      const ip = { "x-real-ip": `198.51.100.${visitor}` }
      for (let i = 1; i <= 20; i++) {
        expect((await request.get(`/p/guess-${i}`, { headers: ip })).status(), `guess ${i}`).toBe(404)
      }
      const blocked = await request.get("/p/guess-21", { headers: ip })
      expect(blocked.status()).toBe(429)
      expect(blocked.headers()["retry-after"]).toBe("600")
      // A real link is refused too, so being refused says nothing about the link.
      expect((await request.get(`/p/${TOKEN}`, { headers: ip })).status()).toBe(429)
      // Someone else is not affected.
      expect((await request.get(`/p/${TOKEN}`, { headers: { "x-real-ip": "198.51.100.200" } })).status()).toBe(200)

      await page.context().setExtraHTTPHeaders(ip)
      const res = await page.goto("/p/austin-weekend")
      expect(res?.status()).toBe(429)
      await expect(page.getByRole("heading", { name: "too many tries" })).toBeVisible()
      const text = await page.locator("main").innerText()
      expect(text).toBe(text.toLowerCase())
    })

    test("opening real links over and over is never refused", async ({ request }) => {
      const ip = { "x-real-ip": `198.51.100.${100 + visitor}` }
      for (let i = 0; i < 40; i++) {
        expect((await request.get(i % 2 ? `/p/${TOKEN}` : "/p/austin-weekend", { headers: ip })).status()).toBe(200)
      }
    })
  })
}

test("the organiser's copy of the link is the random one", async ({ context, baseURL, page }) => {
  await seed(USER_ID)
  await signIn(context, baseURL!)
  await page.goto(`/p/${TOKEN}`)
  await expect(page.getByText("secret dinner").first()).toBeVisible()
  const html = await page.content()
  expect(html).not.toContain("/p/weekend-away")
})

test.describe("story 72", () => {
  test("someone on the plan holding its old readable link is sent on to the random one", async ({ context, baseURL, page }) => {
    await seed()
    await signIn(context, baseURL!)
    await mock({ rpc: { resolve_old_trip_link: TOKEN } })
    await page.goto("/p/weekend-away")
    await expect(page.getByText("secret dinner").first()).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(`/p/${TOKEN}`)
  })

  test("stealing a plan you already stole offers your copy first", async ({ context, baseURL, page }) => {
    const COPY_ID = "88888888-8888-4888-8888-888888888888"
    await resetMock(
      0,
      {
        itineraries: [
          { id: PUBLIC_ID, slug: "austin-weekend", title: "austin weekend", user_id: OWNER_ID, is_public: true, show_on_discover: true, kind: "event" },
          { id: COPY_ID, slug: TOKEN, link_token: TOKEN, title: "austin weekend", user_id: USER_ID, is_public: false, show_on_discover: false, stolen_from_id: PUBLIC_ID, created_at: "2026-12-01T00:00:00Z", kind: "event" },
        ],
      },
      { steal_itinerary: "99999999-9999-4999-8999-999999999999" },
    )
    await signIn(context, baseURL!)
    await page.goto(`/steal/${PUBLIC_ID}`)
    await expect(page.getByRole("heading", { name: "you already have a copy" })).toBeVisible()
    await expect(page.getByRole("link", { name: "open my copy" })).toHaveAttribute("href", `/event/${COPY_ID}`)
    await expect(page.getByRole("link", { name: "make another copy" })).toHaveAttribute("href", `/steal/${PUBLIC_ID}?again=1`)
  })
})
