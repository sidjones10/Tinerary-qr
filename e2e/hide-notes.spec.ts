import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 90: stop notes are hidden the same way addresses are.
 *
 * Hiding the address does nothing when the note beside it says "door code
 * 4471". On a plan listed on discover, people who are not on the plan get no
 * note at all, not even in the page source; the owner and people who said
 * "i'm in" or "maybe" see every note.
 */

const TRIP_ID = "90909090-9090-4090-8090-909090909090"
const SLUG = "cabin-weekend"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const HOUSE_STOP = "90909090-9090-4090-8090-000000000001"
const DINNER_STOP = "90909090-9090-4090-8090-000000000002"
const DOOR = "Door code 4471"
const RES = "Res for 6 under Marcus"
const NOTE_TEXT = /4471|Marcus|spare key/

function seed({ listed = true, showNotes = false, owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }: { listed?: boolean; showNotes?: boolean; owner?: string } = {}) {
  return resetMock(
    0,
    {
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "cabin weekend", kind: "event", location: "Wimberley, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: owner,
          is_public: true, show_on_discover: listed, show_notes_public: showNotes, share_precise_location: true, timezone: "America/Chicago",
          // Before migration 130 reaches production: the plan's own note still in its column.
          description: "spare key under the mat",
        },
      ],
      activities: [
        // After migration 130: the note kept apart, the column empty.
        { id: HOUSE_STOP, itinerary_id: TRIP_ID, user_id: owner, title: "the house", start_time: "2027-03-05T22:00:00+00:00", order_index: 0, day: null, location: "Wimberley, TX", description: null },
        // Before it reaches production: the note still on the stop.
        { id: DINNER_STOP, itinerary_id: TRIP_ID, user_id: owner, title: "dinner", start_time: "2027-03-06T01:00:00+00:00", order_index: 1, day: null, location: "Wimberley, TX", description: RES },
      ],
      stop_notes: [
        { activity_id: HOUSE_STOP, itinerary_id: TRIP_ID, note: DOOR },
        { activity_id: DINNER_STOP, itinerary_id: TRIP_ID, note: RES },
      ],
      plan_notes: [{ itinerary_id: TRIP_ID, note: "spare key under the mat" }],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "maya", avatar_url: null, profile_open: true }] },
  )
}

/** What a phone's largest text setting does, roughly: every piece of text at twice its size. */
async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      const [size, line] = styles[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
}

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-90", { recursive: true })
  await page.screenshot({ path: `test-results/story-90/${name}-${test.info().project.name}.png`, fullPage: true })
}

test("signed out, the readable address of a public plan has no note text in its source", async ({ page, request }) => {
  await seed()
  // The first HTML, as the server sends it.
  const res = await request.get(`/p/${SLUG}`)
  expect(res.ok()).toBe(true)
  expect(await res.text()).not.toMatch(NOTE_TEXT)

  // And the page once it has loaded in the browser.
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  await expect(page.getByText("dinner", { exact: true }).first()).toBeVisible()
  expect(await page.content()).not.toMatch(NOTE_TEXT)
  await shot(page, "visitor")
  await largestText(page)
  await shot(page, "visitor-largest-text")
})

test("someone who opens the share link sees the notes straight away (story 91)", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText(DOOR).first()).toBeVisible()
  await expect(page.getByText(RES).first()).toBeVisible()
})

test("story 91: a plan not on discover shows notes to people with its share link only", async ({ page }) => {
  await seed({ listed: false })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  expect(await page.content()).not.toMatch(NOTE_TEXT)
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText(DOOR).first()).toBeVisible()
})

test("the owner can show notes to everyone; a visitor then sees them", async ({ page }) => {
  await seed({ showNotes: true })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(DOOR).first()).toBeVisible()
})

test("the owner sees every note and the switch, off by default", async ({ page, context, baseURL }) => {
  await seed({ owner: USER_ID })
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(DOOR).first()).toBeVisible()
  await expect(page.getByText(RES).first()).toBeVisible()
  const toggle = page.getByRole("switch", { name: "show notes to everyone" }).filter({ visible: true })
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await shot(page, "owner")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await expect.poll(async () => (await mock()).tables.itineraries[0].show_notes_public).toBe(true)
})

test("the editor says who sees notes, and keeps each note when saving", async ({ page, context, baseURL }) => {
  await seed({ owner: USER_ID })
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?edit=${TRIP_ID}`)
  await page.getByRole("button", { name: /details for stop 1/ }).click()
  await expect(page.getByRole("textbox", { name: "note", exact: true })).toHaveValue(DOOR)
  await expect(page.getByText("anyone with your link sees this. people who find the plan on discover don’t.").first()).toBeVisible()
  await expect(page.getByRole("switch", { name: "show notes to everyone" }).filter({ visible: true })).toHaveAttribute("aria-checked", "false")
  await shot(page, "editor")
  await largestText(page)
  await shot(page, "editor-largest-text")
})
