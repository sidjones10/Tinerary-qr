import { expect, test, type Page } from "@playwright/test"
import { MOCK_URL } from "./mock-supabase.mjs"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 89: a link that was sent never dies.
 *
 * Make a plan, copy its link, switch it private, public, private and rename
 * it: the copied link opens the plan signed out every time, and so does the
 * printed card's QR code. Links sent before the update open their plan; a
 * readable address of a private plan says "private now", never "deleted".
 * Runs at 375px and on desktop.
 */

const PLAN_ID = "5b5b5b5b-5b5b-4b5b-8b5b-5b5b5b5b5b5b"
const OLD_ID = "6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c6c"
const GONE_ID = "7d7d7d7d-7d7d-4d7d-8d7d-7d7d7d7d7d7d"
const TOKEN = "9e1f2a3b4c5d4e6f8a7b6c5d4e3f2a1b"
const STOP = "chisos basin trail"

function plan(over: Record<string, unknown> = {}) {
  return {
    id: PLAN_ID,
    slug: "big-bend-road-trip",
    title: "big bend road trip",
    kind: "trip",
    location: "Big Bend, TX",
    start_date: "2027-03-05",
    end_date: "2027-03-07",
    date_tbd: false,
    user_id: USER_ID,
    is_public: true,
    show_on_discover: false,
    share_precise_location: true,
    timezone: "America/Chicago",
    ...over,
  }
}

async function seed() {
  await resetMock(
    0,
    {
      itineraries: [
        plan(),
        // The Crawl: private, moved to a random link by story 72. Its old
        // readable link was sent to friends before that.
        plan({ id: OLD_ID, slug: "the-crawl", title: "The Crawl", user_id: "44444444-4444-4444-8444-444444444444" }),
      ],
      trip_addresses: [
        { address: "big-bend-road-trip", itinerary_id: PLAN_ID, kind: "readable" },
        { address: TOKEN, itinerary_id: PLAN_ID, kind: "share" },
        { address: "the-crawl", itinerary_id: OLD_ID, kind: "legacy" },
        { address: "the-crawl-de59", itinerary_id: OLD_ID, kind: "legacy" },
        { address: "bday", itinerary_id: GONE_ID, kind: "legacy" },
      ],
      activities: [
        { id: "8f8f8f8f-8f8f-4f8f-8f8f-8f8f8f8f8f81", itinerary_id: PLAN_ID, user_id: USER_ID, title: STOP, start_time: null, order_index: 1, day: null, location: null, description: null },
        { id: "8f8f8f8f-8f8f-4f8f-8f8f-8f8f8f8f8f82", itinerary_id: OLD_ID, user_id: USER_ID, title: "frenchmen street", start_time: null, order_index: 1, day: null, location: null, description: null },
      ],
    },
    { trip_exists: true, trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }] },
  )
}

/** Change the plan the way the owner's switches and editor do. */
async function change(fields: Record<string, unknown>) {
  const res = await fetch(`${MOCK_URL}/rest/v1/itineraries?id=eq.${PLAN_ID}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", apikey: "service-role-key" },
    body: JSON.stringify(fields),
  })
  expect(res.ok).toBe(true)
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

// Each test is its own visitor, so link misses are not counted against the next.
let visitor = 0
test.beforeEach(async ({ context }) => {
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-real-ip": `192.0.2.${visitor}` })
  await seed()
})

test("the copied link opens the plan signed out after private, public, private and a rename", async ({ browser, context, baseURL, page }) => {
  await signIn(context, baseURL!)
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! })
  await page.goto("/p/big-bend-road-trip")
  await expect(page.getByText(STOP).first()).toBeVisible()
  await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
  const sheet = page.getByRole("dialog", { name: "add people" })
  await expect(sheet.getByText(`/p/${TOKEN}`)).toBeVisible()
  await sheet.getByRole("button", { name: "copy link" }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe(`${baseURL}/p/${TOKEN}`)

  const friend = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": `192.0.2.${100 + visitor}` } })
  const theirs = await friend.newPage()
  for (const [step, fields] of [
    ["as made", {}],
    ["private", { show_on_discover: false }],
    ["public", { show_on_discover: true }],
    ["private again", { show_on_discover: false }],
    ["renamed", { title: "west texas, finally" }],
  ] as const) {
    await change(fields)
    const res = await theirs.goto(copied)
    expect(res?.status(), step).toBe(200)
    await expect(theirs.getByText(STOP).first(), step).toBeVisible()
    await expect(theirs.getByText(/deleted/)).toHaveCount(0)
  }
  await friend.close()
})

test("a printed card's QR code opens the plan after the same changes", async ({ browser, context, baseURL, page }) => {
  await signIn(context, baseURL!)
  await page.goto(`/itinerary/${PLAN_ID}/print`)
  // The card prints the link it encodes, on the real site.
  await expect(page.getByText(`tinerary.com/p/${TOKEN}`).first()).toBeVisible()

  const friend = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": `192.0.2.${150 + visitor}` } })
  const theirs = await friend.newPage()
  for (const fields of [{ show_on_discover: true }, { show_on_discover: false }, { title: "renamed" }]) {
    await change(fields)
    // What the QR code opens, on this server.
    await theirs.goto(`/p/${TOKEN}`)
    await expect(theirs.getByText(STOP).first()).toBeVisible()
  }
  await friend.close()
})

for (const who of ["signed out", "signed in"] as const) {
  test.describe(who, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      if (who === "signed in") {
        // Someone who is not on these plans.
        await signIn(context, baseURL!)
        await change({ user_id: "44444444-4444-4444-8444-444444444444" })
      }
    })

    test("a link sent before the update opens its private plan again (/p/the-crawl)", async ({ page }) => {
      for (const link of ["/p/the-crawl", "/p/the-crawl-de59", "/p/The-Crawl"]) {
        const res = await page.goto(link)
        expect(res?.status(), link).toBe(200)
        await expect(page.getByText("frenchmen street").first(), link).toBeVisible()
      }
    })

    test("the readable address of a private plan says private now and whose it is, never deleted", async ({ page }) => {
      await page.goto("/p/big-bend-road-trip")
      await expect(page.getByRole("heading", { name: "this plan is private now" })).toBeVisible()
      await expect(page.getByText(/ask Tess for their link\./)).toBeVisible()
      await expect(page.getByText(STOP)).toHaveCount(0)
      expect(await page.content()).not.toContain(STOP)
      await expect(page.getByText(/deleted/)).toHaveCount(0)
      await largestText(page)
      const heading = page.getByRole("heading", { name: "this plan is private now" })
      await expect(heading).toBeVisible()
      const box = await heading.boundingBox()
      const width = page.viewportSize()!.width
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1)
    })

    test("the same address opens the plan once it is public", async ({ page }) => {
      await change({ show_on_discover: true })
      await page.goto("/p/big-bend-road-trip")
      await expect(page.getByText(STOP).first()).toBeVisible()
    })

    test('"deleted" only for a plan that was deleted; a mistyped link says so', async ({ page }) => {
      await page.goto("/p/bday")
      await expect(page.getByRole("heading", { name: "this plan was deleted" })).toBeVisible()
      const res = await page.goto("/p/big-bend-roadtrip")
      expect(res?.status()).toBe(404)
      await expect(page.getByRole("heading", { name: /we can.t find that trip/ })).toBeVisible()
      await expect(page.getByText(/deleted/)).toHaveCount(0)
    })
  })
}
