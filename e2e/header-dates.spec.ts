import { expect, test } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 84: the header dates and the day labels agree.
 *
 * The trip is the live /p/nyc row: feb 4–6, no time zone saved, and every
 * stop stamped on feb 3 by an older editor while naming the day it is on.
 * The header and each day label must read the trip's own dates, for a viewer
 * behind the owner and one ahead, signed in or out, at the largest text size.
 */

const TRIP_ID = "84848484-8484-4484-8484-848484848484"
const OWNER_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "nyc-day-labels"

function seed(ownerId: string) {
  let n = 0
  const stop = (title: string, day: string, start_time: string) => ({
    id: `84848484-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    itinerary_id: TRIP_ID,
    user_id: ownerId,
    title,
    start_time,
    order_index: n,
    day,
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
          title: "nyc",
          kind: null,
          location: "New York, NY",
          start_date: "2026-02-04",
          end_date: "2026-02-06",
          date_tbd: false,
          user_id: ownerId,
          is_public: true,
          show_on_discover: false,
          share_precise_location: true,
          timezone: null,
        },
      ],
      activities: [
        stop("airport", "Day 1", "2026-02-03T12:00:00+00:00"),
        stop("first fridays", "Day 1", "2026-02-04T01:00:00+00:00"),
        stop("brunch", "Day 2", "2026-02-03T16:30:00+00:00"),
        stop("battery park", "Day 3", "2026-02-03T16:00:00+00:00"),
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "sam", avatar_url: null, profile_open: true }] },
  )
}

const HEADER = "wed feb 4 – fri feb 6"
const DAYS = ["wed feb 4", "thu feb 5", "fri feb 6"]

for (const who of ["signed out", "signed in as the organiser"] as const) {
  for (const timezoneId of ["Pacific/Honolulu", "Asia/Tokyo"]) {
    test.describe(`${who}, browser in ${timezoneId}`, () => {
      test.use({ timezoneId })

      test.beforeEach(async ({ context, baseURL }) => {
        await seed(who === "signed out" ? OWNER_ID : USER_ID)
        if (who !== "signed out") await signIn(context, baseURL!)
      })

      test("the first HTML has the header dates and matching day labels", async ({ request }) => {
        const html = await (await request.get(`/p/${SLUG}`)).text()
        const text = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
        expect(text.toLowerCase()).toContain(HEADER)
        for (const day of DAYS) expect(text.toLowerCase()).toContain(day)
        expect(text.toLowerCase()).not.toContain("tue feb 3")
      })

      test("after loading, at the largest text size, the header and day labels agree", async ({ page }) => {
        await page.goto(`/p/${SLUG}`)
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" })
        const body = page.locator("body")
        await expect(body).toContainText(HEADER, { ignoreCase: true })
        for (const day of DAYS) await expect(body).toContainText(day, { ignoreCase: true })
        await expect(body).not.toContainText("tue feb 3", { ignoreCase: true })
        await expect(body).toContainText("brunch", { ignoreCase: true })
      })
    })
  }
}
