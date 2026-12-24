import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 63: public plans can hide the exact address.
 *
 * A public birthday dinner must not put someone's home address on discover.
 * People who are not on the plan see each stop's name and the area; the owner
 * and people who said "i'm in" or "maybe" see the full address. The address
 * is not in what a logged-out visitor's browser is sent at all.
 */

const TRIP_ID = "63636363-6363-4363-8363-636363636363"
const SLUG = "maya-turns-30"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const HOME_STOP = "63636363-6363-4363-8363-000000000001"
const BAR_STOP = "63636363-6363-4363-8363-000000000002"
const HOME = "maya's place, 1418 W Magnolia Ave, San Antonio, TX 78201"
const BAR = "rosario's, 910 S Alamo St, San Antonio"
const STREET = /1418|Magnolia|910 S|Alamo St|78201/

function seed({ listed = true, showAll = false, owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }: { listed?: boolean; showAll?: boolean; owner?: string } = {}) {
  return resetMock(
    0,
    {
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "maya turns 30", kind: "event", location: "San Antonio, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: owner,
          is_public: true, show_on_discover: listed, show_exact_addresses: showAll, share_precise_location: true, timezone: "America/Chicago",
        },
      ],
      activities: [
        // After migration 123: the area on the stop, the address kept apart.
        { id: HOME_STOP, itinerary_id: TRIP_ID, user_id: owner, title: "dinner", start_time: "2027-03-06T01:00:00+00:00", order_index: 0, day: null, location: "maya's place, San Antonio, TX", description: null },
        // Before it reaches production: the address still on the stop.
        { id: BAR_STOP, itinerary_id: TRIP_ID, user_id: owner, title: "drinks", start_time: "2027-03-06T03:00:00+00:00", order_index: 1, day: null, location: BAR, description: null },
      ],
      stop_addresses: [
        { activity_id: HOME_STOP, itinerary_id: TRIP_ID, address: HOME },
        { activity_id: BAR_STOP, itinerary_id: TRIP_ID, address: BAR },
      ],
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
  mkdirSync("test-results/story-63", { recursive: true })
  await page.screenshot({ path: `test-results/story-63/${name}-${test.info().project.name}.png`, fullPage: true })
}

test("a logged-out visitor to a public plan is sent no street address at all", async ({ page, request }) => {
  await seed()
  // The first HTML, as the server sends it.
  const res = await request.get(`/p/${SLUG}`)
  expect(res.ok()).toBe(true)
  expect(await res.text()).not.toMatch(STREET)

  // And the page once it has loaded in the browser.
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("rosario's, San Antonio", { exact: true }).first()).toBeVisible()
  await expect(page.getByText("maya's place, San Antonio, TX", { exact: true }).first()).toBeVisible()
  expect(await page.content()).not.toMatch(STREET)
  await shot(page, "visitor")
  await largestText(page)
  await shot(page, "visitor-largest-text")
})

test("story 91: someone who opens the share link gets the full addresses before answering", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText(HOME, { exact: true }).first()).toBeVisible()
  await expect(page.getByText(BAR, { exact: true }).first()).toBeVisible()
})

test("story 91: a private plan shows full addresses to people with its share link only", async ({ page }) => {
  await seed({ listed: false })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("rosario's, San Antonio", { exact: true }).first()).toBeVisible()
  expect(await page.content()).not.toMatch(STREET)
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText(BAR, { exact: true }).first()).toBeVisible()
  await expect(page.getByText(HOME, { exact: true }).first()).toBeVisible()
})

test("the owner sees every address and the switch, off by default", async ({ page, context, baseURL }) => {
  await seed({ owner: USER_ID })
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(HOME, { exact: true }).first()).toBeVisible()
  const toggle = page.getByRole("switch", { name: "show exact addresses to everyone" }).filter({ visible: true })
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await expect(page.getByText("anyone with your link sees every address. people who find the plan on discover see the area only.").filter({ visible: true })).toBeVisible()
  await shot(page, "owner")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await expect.poll(async () => (await mock()).tables.itineraries[0].show_exact_addresses).toBe(true)
})

test("the owner can let everyone see the addresses", async ({ page }) => {
  await seed({ showAll: true })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(BAR, { exact: true }).first()).toBeVisible()
})

test("an address typed into a note on a public plan is asked about once", async ({ page, context, baseURL }) => {
  await resetMock(0)
  await signIn(context, baseURL!)
  await page.goto("/start/plan?type=event")
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.getByLabel("stop 1 name").fill("dinner")
  await page.getByRole("button", { name: /details for stop 1/ }).click()
  await page.getByRole("textbox", { name: "note", exact: true }).fill("at 1418 W Magnolia Ave, bring chips")
  // Story 92: a note makes the plan start private. This owner makes it public.
  const everyone = page.getByRole("button", { name: "anyone with the link or on discover" })
  await expect(everyone).toHaveAttribute("aria-pressed", "false")
  await everyone.click()
  await page.getByRole("button", { name: "make it public" }).click()
  await expect(everyone).toHaveAttribute("aria-pressed", "true")

  const question = page.getByText("this looks like an address. hide it from people who aren’t on the plan?")
  await expect(question).toBeVisible()
  await expect(page.getByRole("switch", { name: "show exact addresses to everyone" }).filter({ visible: true })).toHaveAttribute("aria-checked", "false")
  await shot(page, "editor-question")
  await largestText(page)
  await shot(page, "editor-question-largest-text")

  await page.getByRole("button", { name: "hide it" }).click()
  await expect(question).toHaveCount(0)
  await expect(page.getByRole("textbox", { name: "note", exact: true })).toHaveValue("bring chips")
  await expect(page.getByRole("textbox", { name: "address" })).toHaveValue("1418 W Magnolia Ave")
  await expect(page.getByText("anyone with your link sees this. people who find the plan on discover see the area only.")).toBeVisible()
})
