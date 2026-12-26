import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/** Story 117: a card on home for the plan left sitting, what it's missing, and one button that opens it there. */

const DRAFT = "17171717-1717-4717-8717-171717171717"
const DRAFT_TITLE = "TEST Lake w/ the Girls"
const TRIP = "17171717-1717-4717-8717-171717171718"
const SLUG = "test-taco-night"
const TRIP_TITLE = "TEST Taco Night"

type Missing = "stops" | "date" | "people"

const draftRow = (missing: Missing) => ({
  id: DRAFT, user_id: USER_ID, title: DRAFT_TITLE, type: "trip", is_published: false, location: "Austin, TX",
  start_date: missing === "people" ? "2027-05-01" : null, end_date: missing === "people" ? "2027-05-01" : null,
  activities: missing === "stops" ? [] : [{ title: "tacos", day: "Day 1" }], content: {}, updated_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z",
})
const trip = {
  id: TRIP, slug: SLUG, title: TRIP_TITLE, kind: "event", location: "Austin, TX", start_date: "2027-04-01", end_date: "2027-04-01", date_tbd: false,
  user_id: USER_ID, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
}

function seed(sitting: unknown, { drafts = [] as unknown[], plans = false } = {}) {
  return resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Tess", username: "tess_t" }],
      drafts,
      itineraries: plans ? [trip] : [],
      activities: plans
        ? [{ id: "efefefef-efef-4fef-8fef-efefefefef17", itinerary_id: TRIP, user_id: USER_ID, title: "tacos", start_time: "2027-04-01T23:00:00+00:00", order_index: 0, day: 1, location: null, description: null }]
        : [],
    },
    {
      my_sitting_plan: sitting,
      resolve_trip_slug: TRIP,
      trip_exists: true,
      trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }],
      home_plans: plans
        ? [{ ...trip, is_owner: true, host_name: "Tess", stolen_from_name: null, my_answer: null, going_names: [], going_count: 0, created_at: "2026-12-01T00:00:00Z" }]
        : [],
    },
  )
}
const sittingDraft = (missing: Missing) => [{ id: DRAFT, source: "draft", slug: null, title: DRAFT_TITLE, kind: "trip", missing }]
const sittingTrip = [{ id: TRIP, source: "plan", slug: SLUG, title: TRIP_TITLE, kind: "event", missing: "people" }]

const card = (page: Page, title = DRAFT_TITLE) => page.getByRole("region", { name: new RegExp(title) })
const calls = async (name: string) => (await mock()).log.filter((l) => l.method === "RPC" && l.table === name).map((l) => l.body)
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-117", { recursive: true })
  await page.screenshot({ path: `test-results/story-117/${name}-${test.info().project.name}.png` })
}

for (const [missing, line, action] of [
  ["stops", "no stops yet.", "add a stop"],
  ["date", "no date yet.", "add a date"],
  ["people", "nobody’s on it yet.", "add people"],
] as const) {
  test(`a draft with ${line} opens right there`, async ({ page, context, baseURL }) => {
    await seed(sittingDraft(missing), { drafts: [draftRow(missing)] })
    await signIn(context, baseURL!)
    await page.goto("/")
    await expect(card(page).getByRole("heading")).toHaveText(`${DRAFT_TITLE} is still a draft.`)
    await expect(card(page).getByText(line)).toBeVisible()
    // Shown once: not again under "drafts".
    await expect(page.getByRole("heading", { name: DRAFT_TITLE })).toHaveCount(1)
    await expect(page.getByRole("heading", { name: "drafts" })).toHaveCount(0)
    await shot(page, `draft-${missing}`)

    await card(page).getByRole("link", { name: action }).click()
    await expect(page).toHaveURL(new RegExp(`draft=${DRAFT}&at=${missing}`))
    const target = missing === "stops" ? page.getByRole("button", { name: "add a stop to day 1" }) : missing === "date" ? page.getByLabel("start date") : page.getByRole("button", { name: "add people", exact: true })
    await expect(target).toBeFocused()
    await expect(target).toBeInViewport()
    await shot(page, `opened-${missing}`)
    await expect.poll(() => calls("note_plan_opened")).toMatchObject([{ p_id: DRAFT }])
  })
}

test("a made plan with nobody on it opens with the add people sheet up, once", async ({ page, context, baseURL }) => {
  await seed(sittingTrip, { plans: true })
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(card(page, TRIP_TITLE).getByRole("heading")).toHaveText(`${TRIP_TITLE} is waiting on you.`)
  await shot(page, "plan-people")
  await card(page, TRIP_TITLE).getByRole("link", { name: "add people" }).click()
  const sheet = page.getByRole("dialog", { name: "add people" })
  await expect(sheet).toBeVisible()
  await shot(page, "plan-people-opened")
  await expect(page).toHaveURL(new RegExp(`/p/${SLUG}$`))
  await expect.poll(() => calls("note_plan_opened")).toMatchObject([{ p_id: TRIP }])
  await page.reload()
  await expect(page.getByRole("heading", { name: TRIP_TITLE })).toBeVisible()
  await expect(sheet).toHaveCount(0)
})

test("a visitor with the same address gets no sheet and marks nothing", async ({ page }) => {
  await seed(null, { plans: true })
  await page.goto(`/p/${SLUG}?add=1`)
  await expect(page.getByRole("heading", { name: TRIP_TITLE })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await calls("note_plan_opened")).toEqual([])
})

test("'not doing this one' asks first, then deletes the draft", async ({ page, context, baseURL }) => {
  await seed(sittingDraft("stops"), { drafts: [draftRow("stops")] })
  await signIn(context, baseURL!)
  await page.goto("/")
  const no = card(page).getByRole("button", { name: "not doing this one" })
  await no.click()
  const ask = page.getByRole("alertdialog")
  await expect(ask).toContainText(`delete "${DRAFT_TITLE}"?`)
  await expect(ask).toContainText("this can't be undone.")
  await shot(page, "not-doing")
  await ask.getByRole("button", { name: "keep it" }).click()
  expect((await mock()).tables.drafts).toHaveLength(1)
  await no.click()
  await ask.getByRole("button", { name: "delete", exact: true }).click()
  await expect(page.getByText("deleted.", { exact: true })).toBeVisible()
  await expect(card(page)).toHaveCount(0)
  expect((await mock()).tables.drafts).toHaveLength(0)
})

test("'not doing this one' on a made plan asks first too", async ({ page, context, baseURL }) => {
  await seed(sittingTrip, { plans: true })
  await signIn(context, baseURL!)
  await page.goto("/")
  await card(page, TRIP_TITLE).getByRole("button", { name: "not doing this one" }).click()
  await expect(page.getByRole("alertdialog")).toContainText("the link stops working for everyone.")
  await page.getByRole("alertdialog").getByRole("button", { name: "keep it" }).click()
  await expect(card(page, TRIP_TITLE)).toBeVisible()
})

test("nothing sitting, or the database isn't ready: home is as it was", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  for (const answer of [[], { __error: { code: "PGRST202", message: "Could not find the function public.my_sitting_plan" } }]) {
    await seed(answer, { drafts: [draftRow("stops")] })
    await page.goto("/")
    await expect(page.getByRole("heading", { name: "drafts" })).toBeVisible()
    await expect(page.getByRole("link", { name: "keep going" })).toBeVisible()
    await expect(page.getByRole("button", { name: "not doing this one" })).toHaveCount(0)
  }
})

test("'just save it' is remembered; it has nobody on it on purpose", async ({ page, context, baseURL }) => {
  await seed(null, { drafts: [draftRow("people")] })
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await page.getByRole("button", { name: "just save it" }).click()
  await expect.poll(() => calls("note_just_saved")).toHaveLength(1)
})

test("the card fits at the largest text", async ({ page, context, baseURL }) => {
  await seed(sittingDraft("people"), { drafts: [draftRow("people")] })
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(card(page)).toBeVisible()
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      const [size, line] = styles[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  expect(await card(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  await card(page).scrollIntoViewIfNeeded()
  await shot(page, "largest")
})
