import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 91: a first name does not unlock private details.
 *
 * Priya found the family reunion on discover, tapped "i'm in", typed a
 * made-up name and got a home address and the family photos. Marcus did the
 * same by adding ?share=1 to the address. Now only the plan's share link,
 * the owner, or someone the owner added is "on the plan".
 */

const TRIP_ID = "91919191-9191-4919-8919-919191919191"
const SLUG = "family-reunion"
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const HOUSE = "91919191-9191-4919-8919-000000000001"
const OTHER_OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const HOME = "aunt linda's, 22 Elm St, Austin, TX"
const DOOR = "Door code 4471"
// What must never be in the public view: the street, the note, and the name
// Priya typed before story 91.
const PRIVATE = /22 Elm|4471|PriyaTest/

function seed(owner = OTHER_OWNER, trip: Record<string, unknown> = {}) {
  return resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Sid", username: "sid" }],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "family reunion", kind: "event", location: "Austin, TX",
          start_date: "2027-07-04", end_date: "2027-07-04", date_tbd: false, user_id: owner,
          is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago",
          ...trip,
        },
      ],
      activities: [
        { id: HOUSE, itinerary_id: TRIP_ID, user_id: owner, title: "the house", start_time: "2027-07-04T17:00:00+00:00", order_index: 0, day: null, location: "aunt linda's, Austin, TX", description: null },
      ],
      stop_addresses: [{ activity_id: HOUSE, itinerary_id: TRIP_ID, address: HOME }],
      stop_notes: [{ activity_id: HOUSE, itinerary_id: TRIP_ID, note: DOOR }],
      // Priya's answer from before story 91: a made-up name typed on discover.
      guest_rsvps: [
        { id: "91919191-9191-4919-8919-000000000101", itinerary_id: TRIP_ID, guest_token: "91919191-9191-4919-8919-000000000201", first_name: "PriyaTest", response: "going" },
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "Sid", avatar_url: null, profile_open: true }] },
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
  mkdirSync("test-results/story-91", { recursive: true })
  await page.screenshot({ path: `test-results/story-91/${name}-${test.info().project.name}.png`, fullPage: true })
}

const answerBar = (page: Page) => page.getByRole("button", { name: "i’m in", exact: true }).filter({ visible: true })

test("from the readable address: no answering, and no address, note or name in the page source", async ({ page, request }) => {
  await seed()
  const res = await request.get(`/p/${SLUG}`)
  expect(res.ok()).toBe(true)
  expect(await res.text()).not.toMatch(PRIVATE)

  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  await expect(page.getByText("aunt linda's, Austin, TX", { exact: true }).first()).toBeVisible()
  // Wait for the visitor's own reads to come back before looking.
  await expect.poll(async () => (await mock()).log.filter((l: any) => l.table === "plan_access").length).toBeGreaterThan(0)
  await expect(answerBar(page)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "who’s in" })).toHaveCount(0)
  expect(await page.content()).not.toMatch(PRIVATE)
  await shot(page, "readable")
  await largestText(page)
  await shot(page, "readable-largest-text")
})

test("?share=1 on the readable address does nothing", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SLUG}?share=1`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  await expect.poll(async () => (await mock()).log.filter((l: any) => l.table === "plan_access").length).toBeGreaterThan(0)
  await expect(answerBar(page)).toHaveCount(0)
  expect(await page.content()).not.toMatch(PRIVATE)
})

test("Priya's old made-up answer on this device unlocks nothing", async ({ page }) => {
  await seed()
  await page.addInitScript(() => localStorage.setItem("tinerary_guest_token", "91919191-9191-4919-8919-000000000201"))
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  await expect.poll(async () => (await mock()).log.filter((l: any) => l.table === "plan_access").length).toBeGreaterThan(0)
  expect(await page.content()).not.toMatch(/22 Elm|4471/)
})

test("from the share link: the address and note show straight away, before answering", async ({ page, request }) => {
  await seed()
  // The first HTML is the public view; the browser's own read brings the
  // details, so a removed answer can't see them.
  const res = await request.get(`/p/${SHARE_LINK}`)
  expect(await res.text()).not.toMatch(PRIVATE)

  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText("22 Elm St").first()).toBeVisible()
  await expect(page.getByText(DOOR).first()).toBeVisible()
  await expect(answerBar(page).first()).toBeVisible()
  await shot(page, "share-link")
  await largestText(page)
  await shot(page, "share-link-largest-text")

  // Coming back by the readable address on the same device still counts.
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText(DOOR).first()).toBeVisible()
})

test("an answer the owner removed sees the public view, even with the share link", async ({ page }) => {
  await seed()
  await mock({ seed: { guest_rsvps_removed: [{ id: "x", itinerary_id: TRIP_ID, guest_token: "91919191-9191-4919-8919-000000000301", first_name: "gone", response: "going" }] } })
  await page.addInitScript(() => localStorage.setItem("tinerary_guest_token", "91919191-9191-4919-8919-000000000301"))
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText("the house", { exact: true }).first()).toBeVisible()
  await expect.poll(async () => (await mock()).log.filter((l: any) => l.table === "plan_access").length).toBeGreaterThan(0)
  expect(await page.content()).not.toMatch(/22 Elm|4471/)
})

test("the owner sees every answer with remove, and can ask before new people see details", async ({ page, context, baseURL }) => {
  await seed(USER_ID)
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  const list = page.getByRole("list", { name: "answers" }).filter({ visible: true })
  await expect(list.getByText("PriyaTest")).toBeVisible()
  await expect(list.getByText("answered without your link")).toBeVisible()
  await expect(list.getByRole("button", { name: /remove/ })).toBeVisible()

  const ask = page.getByRole("switch", { name: "ask me before a new person sees details" }).filter({ visible: true })
  await expect(ask).toHaveAttribute("aria-checked", "false")
  await shot(page, "owner")
  await ask.click()
  await expect(ask).toHaveAttribute("aria-checked", "true")
  await expect.poll(async () => (await mock()).tables.itineraries[0].ask_before_details).toBe(true)
  await largestText(page)
  await shot(page, "owner-largest-text")

  // It still says on after a reload.
  await page.reload()
  await expect(ask).toHaveAttribute("aria-checked", "true")
})

test("with ask-first on, the share link shows the public view until the owner says ok", async ({ page }) => {
  await seed(OTHER_OWNER, { ask_before_details: true })
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(answerBar(page).first()).toBeVisible()
  expect(await page.content()).not.toMatch(/22 Elm|4471/)
  await answerBar(page).first().click()
  await page.getByLabel("your first name").filter({ visible: true }).fill("Dani")
  await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
  await expect(page.getByText("you’re in, Dani").filter({ visible: true })).toBeVisible()
  expect(await page.content()).not.toMatch(/22 Elm|4471/)

  // The owner says ok.
  const rows = (await mock()).tables.guest_rsvps
  const dani = rows.find((r: any) => r.first_name === "Dani")
  expect(dani.held).toBe(true)
  dani.held = false
  await seed(OTHER_OWNER, { ask_before_details: true })
  await mock({ seed: { guest_rsvps: [dani] } })
  await page.reload()
  await expect(page.getByText(DOOR).first()).toBeVisible()
})

test("an answer waiting for the owner has \"let them in\", which lets that person in", async ({ page, context, baseURL }) => {
  await seed(USER_ID, { ask_before_details: true })
  await mock({
    seed: {
      guest_rsvps: [
        { id: "91919191-9191-4919-8919-000000000102", itinerary_id: TRIP_ID, guest_token: "91919191-9191-4919-8919-000000000202", first_name: "Dani", response: "going", held: true, joined_via: "share_link" },
      ],
    },
  })
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  const list = page.getByRole("list", { name: "answers" }).filter({ visible: true })
  const letIn = list.getByRole("button", { name: "let them in: Dani" })
  await expect(letIn).toHaveText("let them in")
  await letIn.scrollIntoViewIfNeeded()
  expect((await letIn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await shot(page, "let-them-in")
  await largestText(page)
  await letIn.scrollIntoViewIfNeeded()
  const box = (await letIn.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await shot(page, "let-them-in-largest-text")

  await letIn.click()
  await expect(letIn).toHaveCount(0)
  await expect(list.getByText("waiting for you")).toHaveCount(0)
  expect((await mock()).tables.guest_rsvps.find((r: any) => r.first_name === "Dani").held).toBe(false)
})
