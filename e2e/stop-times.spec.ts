import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 52: a stop's time is the same for everyone.
 *
 * The trip is in Chicago. Its stops are at 9:00 AM, 7:30 PM and 11:45 PM
 * there, for every viewer, in the first HTML and after the page has loaded.
 * The server runs in UTC (see playwright.config.ts), as production does.
 */

const TRIP_ID = "22222222-2222-4222-8222-222222222222"
const OWNER_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "austin-weekend-ab12"
const TIMES = ["9:00 AM", "7:30 PM", "11:45 PM"]
const ZONES = ["America/Los_Angeles", "Europe/London", "Asia/Tokyo"]

function seed(ownerId: string) {
  const stop = (n: number, title: string, start_time: string) => ({
    id: `44444444-4444-4444-8444-44444444444${n}`,
    itinerary_id: TRIP_ID,
    user_id: ownerId,
    title,
    start_time,
    order_index: n,
    day: null,
    location: null,
    description: null,
  })
  return resetMock(
    0,
    {
      itineraries: [
        {
          id: TRIP_ID,
          slug: SLUG,
          title: "austin weekend",
          kind: "event",
          location: "Austin, TX",
          start_date: "2027-03-05",
          end_date: "2027-03-05",
          date_tbd: false,
          user_id: ownerId,
          is_public: true,
          show_on_discover: false,
          share_precise_location: true,
          timezone: "America/Chicago",
        },
      ],
      activities: [
        // Chicago is UTC-6 in March before the clocks change.
        stop(1, "coffee", "2027-03-05T15:00:00+00:00"),
        stop(2, "dinner", "2027-03-06T01:30:00+00:00"),
        stop(3, "last call", "2027-03-06T05:45:00+00:00"),
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "sam", avatar_url: null, profile_open: true }] },
  )
}

// The page shows them in lowercase; the text underneath is the same either way.
const clockTimes = (text: string) => (text.match(/\b\d{1,2}:\d{2}\s?[AP]M\b/gi) ?? []).map((t) => t.toUpperCase())

/** Every clock time on the page, read again and again from the first paint until it has settled. */
async function timesSeenWhileLoading(page: Page): Promise<string[][]> {
  const seen: string[][] = []
  await page.goto(`/p/${SLUG}`, { waitUntil: "commit" })
  const until = Date.now() + 6000
  while (Date.now() < until) {
    const text = await page.evaluate(() => document.body?.innerText ?? "").catch(() => "")
    const times = clockTimes(text)
    if (times.length) seen.push(times)
    await page.waitForTimeout(100)
  }
  return seen
}

for (const who of ["signed out", "signed in as a guest", "signed in as the organiser"] as const) {
  for (const timezoneId of ZONES) {
    test.describe(`${who}, browser in ${timezoneId}`, () => {
      test.use({ timezoneId })

      test.beforeEach(async ({ context, baseURL }) => {
        await seed(who === "signed in as the organiser" ? USER_ID : OWNER_ID)
        if (who !== "signed out") await signIn(context, baseURL!)
      })

      test("the first HTML already has the trip's own times", async ({ request }) => {
        const html = await (await request.get(`/p/${SLUG}`)).text()
        const text = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ")
        expect(clockTimes(text)).toEqual(TIMES)
      })

      test("the times never change while the page loads", async ({ page }) => {
        const seen = await timesSeenWhileLoading(page)
        expect(seen.length).toBeGreaterThan(5)
        for (const times of seen) expect(times).toEqual(TIMES)
      })
    })
  }
}
