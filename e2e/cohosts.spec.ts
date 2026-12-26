import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { MOCK_URL } from "./mock-supabase.mjs"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 118, part 1: the owner makes someone a co-host; a co-host adds and
 * changes stops and is offered nothing else. What the database refuses is
 * tested on the real rules in __tests__/db/cohosts-db.test.ts.
 */
const TRIP_ID = "18181818-1818-4818-8818-181818181818"
const SLUG = "test-lake-weekend"
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const OTHER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const MAYA = "abababab-abab-4bab-8bab-abababababab"
const JORDAN = "efefefef-efef-4fef-8fef-efefefefefef"
const HOUSE = "18181818-1818-4818-8818-000000000001"
const TACOS = "18181818-1818-4818-8818-000000000002"

function seed({ owner, trip = {}, attendees = [], more = {} }: { owner: string; trip?: Record<string, unknown>; attendees?: any[]; more?: Record<string, any[]> }) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: MAYA, name: "maya reyes", username: "mayar" },
        { id: JORDAN, name: "jordan", username: "jordan_k" },
        { id: OTHER, name: "sid", username: "sid" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "TEST Lake Weekend", kind: "trip", location: "Austin, TX",
          start_date: "2027-07-02", end_date: "2027-07-03", date_tbd: false, user_id: owner,
          is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago", ...trip,
        },
      ],
      activities: [
        { id: HOUSE, itinerary_id: TRIP_ID, user_id: owner, title: "the lake house", start_time: "2027-07-02T20:00:00+00:00", order_index: 0, day: "Day 1", location: "Austin, TX", description: null },
        { id: TACOS, itinerary_id: TRIP_ID, user_id: owner, title: "tacos", start_time: null, order_index: 1, day: "Day 1", location: null, description: null },
      ],
      stop_credits: [{ activity_id: TACOS, itinerary_id: TRIP_ID, added_by: USER_ID }],
      itinerary_attendees: attendees.map((a, i) => ({ id: `18181818-1818-4818-8818-1000000000${10 + i}`, itinerary_id: TRIP_ID, ...a })),
      ...more,
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: owner === USER_ID ? "Tess" : "sid", avatar_url: null, profile_open: true }] },
  )
}
const cohostSeed = () => seed({ owner: OTHER, attendees: [{ user_id: USER_ID, role: "admin" }] })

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
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

async function shot(page: Page, name: string, of?: string) {
  mkdirSync("test-results/story-118", { recursive: true })
  const path = `test-results/story-118/${name}-${test.info().project.name}.png`
  if (of) {
    // Tall enough that the bar at the bottom of a phone doesn't cover it.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: size.width, height: 2600 })
    await page.locator(of).screenshot({ path })
    await page.setViewportSize(size)
  } else await page.screenshot({ path, fullPage: true })
}

test("the owner picks a co-host from the people on the plan, then removes them", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed({
    owner: USER_ID,
    attendees: [{ user_id: MAYA, role: "member" }, { user_id: JORDAN, role: "member" }],
    more: { guest_rsvps: [{ id: "18181818-1818-4818-8818-000000000301", itinerary_id: TRIP_ID, guest_token: "18181818-1818-4818-8818-000000000302", first_name: "Priya", response: "going", joined_via: "share_link" }] },
  })
  await page.goto(`/p/${SLUG}`)
  const box = page.locator("[data-cohosts]")
  await box.getByRole("button", { name: "add a co-host" }).click()
  // Only people with an account; Priya gave just a first name.
  await expect(box.getByRole("list", { name: "people on the plan" }).getByRole("listitem")).toHaveCount(2)
  await expect(box.getByText("Priya")).toHaveCount(0)
  await shot(page, "picker", "[data-cohosts]")
  await largestText(page)
  expect(await noSideways(page)).toBe(true)
  await shot(page, "picker-largest-text", "[data-cohosts]")
  await page.reload()
  await box.getByRole("button", { name: "add a co-host" }).click()

  await box.getByRole("button", { name: "make maya a co-host" }).click()
  await expect(box.getByText("maya can edit stops now.")).toBeVisible()
  await expect(box.getByRole("list", { name: "co-hosts" })).toContainText("maya")
  await shot(page, "picked", "[data-cohosts]")

  await box.getByRole("button", { name: "remove maya as a co-host", exact: true }).click()
  await box.getByRole("button", { name: "yes, remove maya as a co-host" }).click()
  await expect(box.getByText("maya can’t edit any more. the stops they added stay.")).toBeVisible()
  await expect(box.getByRole("list", { name: "co-hosts" })).toHaveCount(0)
})

test("the owner picks someone by email: one email with the plan's share link", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed({ owner: USER_ID })
  await page.goto(`/p/${SLUG}`)
  const box = page.locator("[data-cohosts]")
  await box.getByRole("button", { name: "add a co-host" }).click()
  await expect(box.getByText(/nobody on the plan has an account yet/)).toBeVisible()
  await box.getByLabel(/or by email/).fill("Cohost.Test@example.com")
  await box.getByRole("button", { name: "send" }).click()
  await expect(box.getByRole("list", { name: "co-hosts" })).toContainText("cohost.test@example.com")
  await expect(box.getByText("hasn’t signed in yet")).toBeVisible()
  await shot(page, "waiting", "[data-cohosts]")

  const { emails } = await mock()
  expect(emails).toHaveLength(1)
  expect(emails[0].html).toContain("Tess made you a co-host. sign in to edit.")
  expect(emails[0].html).toContain(`/p/${SHARE_LINK}?cohost=1`)

  // Their own address is refused, and nothing is sent.
  await box.getByRole("button", { name: "add a co-host" }).click()
  await box.getByLabel(/or by email/).fill("tester@example.com")
  await box.getByRole("button", { name: "send" }).click()
  await expect(box.getByText("that’s your own address. this plan is already yours.")).toBeVisible()
  expect((await mock()).emails).toHaveLength(1)
})

test("the email's link, signed out: asked to sign in to edit", async ({ page }) => {
  await seed({ owner: OTHER })
  await page.goto(`/p/${SHARE_LINK}?cohost=1`)
  const bar = page.locator("[data-cohost-bar]")
  await expect(bar).toContainText("sid made you a co-host. sign in to edit.")
  await shot(page, "email-link-signed-out")
  await bar.getByRole("link", { name: "sign in to edit" }).click()
  await expect(page).toHaveURL(new RegExp(`/auth\\?redirectTo=${encodeURIComponent(`/p/${SHARE_LINK}?cohost=1`)}`))
})

test("signed in with the address that was picked: a co-host from then on", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed({ owner: OTHER, more: { cohost_invites: [{ id: "18181818-1818-4818-8818-000000000401", itinerary_id: TRIP_ID, email: "tester@example.com" }] } })
  await page.goto(`/p/${SHARE_LINK}?cohost=1`)
  await expect(page.getByRole("link", { name: "edit stops" })).toBeVisible()
})

test("a co-host is offered stops and nothing else", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await cohostSeed()
  await page.goto(`/p/${SLUG}`)
  await expect(page.locator("[data-cohost-bar]")).toContainText("you’re a co-host")
  for (const name of [/^edit trip/, /cover media/, /add people/]) await expect(page.getByRole("link", { name }).or(page.getByRole("button", { name }))).toHaveCount(0)
  await expect(page.locator("[data-cohosts]")).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "answers" })).toHaveCount(0)
  await expect(page.getByRole("switch")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "steal this trip" }).filter({ visible: true })).toHaveCount(test.info().project.name === "phone" ? 0 : 1)
  await shot(page, "cohost-plan")
  await largestText(page)
  expect(await noSideways(page)).toBe(true)

  await page.goto(`/p/${SLUG}`)
  await page.getByRole("link", { name: "edit stops" }).click()
  await expect(page.getByRole("heading", { name: "TEST Lake Weekend" })).toBeVisible()
  await expect(page.getByText("who can see it")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /delete (this )?(trip|event)/ })).toHaveCount(0)
  await expect(page.locator("#plan-title, #plan-date, #plan-end, #plan-place")).toHaveCount(0)
})

test("a co-host changes the owner's stop, adds one, deletes their own, not the owner's", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await cohostSeed()
  await page.goto(`/start/stops?plan=${TRIP_ID}`)
  await page.getByRole("button", { name: "details for day 1 stop 1" }).click()
  await expect(page.getByRole("button", { name: "delete day 1 stop 1" })).toHaveCount(0)
  await page.getByLabel("day 1 stop 1 name").fill("The Lake House, 3 beds")
  await page.locator(`#stop-note-${HOUSE}`).fill("Key under the mat")
  await shot(page, "editor")
  await largestText(page)
  expect(await noSideways(page)).toBe(true)
  await shot(page, "editor-largest-text")

  await page.reload()
  await page.getByLabel("day 1 stop 1 name").fill("The Lake House, 3 beds")
  await page.getByRole("button", { name: "details for day 1 stop 2" }).click()
  await page.getByRole("button", { name: "delete day 1 stop 2" }).click()
  await page.getByRole("button", { name: "add a stop to day 2" }).click()
  await page.getByLabel("day 2 stop 1 name").fill("Kayaks")
  await page.getByRole("button", { name: "save changes" }).click()
  await expect(page).toHaveURL(new RegExp(`/p/${SLUG}$`))
  await expect(page.getByText("The Lake House, 3 beds").first()).toBeVisible()

  const { tables, log } = await mock()
  expect(tables.activities.map((a) => [a.title, a.day]).sort()).toEqual([["Kayaks", "Day 2"], ["The Lake House, 3 beds", "Day 1"]])
  // The plan itself was never written, and the one changed stop only where it changed.
  expect(log.filter((l) => l.table === "itineraries" && l.method === "PATCH")).toEqual([])
  expect(log.filter((l) => l.table === "activities" && l.method === "PATCH").map((l) => l.body)).toEqual([{ title: "The Lake House, 3 beds" }])
})

test("removed while editing: the save is refused and says so", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await cohostSeed()
  await page.goto(`/start/stops?plan=${TRIP_ID}`)
  await page.getByLabel("day 1 stop 1 name").fill("something else")
  await mock({ rpc: { plan_access: { role: "group", on_plan: true, can_answer: true, held: false, cohost: false } } })
  await page.getByRole("button", { name: "save changes" }).click()
  await expect(page.getByText(/you’re not a co-host on this plan any more/)).toBeVisible()
  await shot(page, "removed-while-editing")
  expect((await mock()).tables.activities.find((a) => a.id === HOUSE).title).toBe("the lake house")
})

test("two people editing: the other person's stop is kept, and the page reads again on focus", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await cohostSeed()
  await page.goto(`/start/stops?plan=${TRIP_ID}`)
  await expect(page.getByLabel("day 1 stop 1 name")).toHaveValue("the lake house")
  const jordanSaves = (title: string) =>
    page.request.patch(`${MOCK_URL}/rest/v1/activities?id=eq.${HOUSE}`, { data: { title } })
  await jordanSaves("the lake house, by jordan")
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(page.getByLabel("day 1 stop 1 name")).toHaveValue("the lake house, by jordan")
  await page.getByLabel("day 1 stop 2 name").fill("tacos al pastor")
  await jordanSaves("the big lake house")
  await page.getByRole("button", { name: "save changes" }).click()
  await expect(page.getByText("tacos al pastor").first()).toBeVisible()
  expect((await mock()).tables.activities.map((a) => a.title)).toEqual(["the big lake house", "tacos al pastor"])
})

test("a signed-in guest, a stranger and a first-name guest see no edit controls", async ({ page, context, baseURL }) => {
  await seed({ owner: OTHER, attendees: [{ user_id: USER_ID, role: "member" }] })
  // First name only, with the share link.
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText("the lake house").first()).toBeVisible()
  await expect.poll(async () => (await mock()).log.filter((l) => l.table === "plan_access").length).toBeGreaterThan(0)
  await expect(page.getByRole("link", { name: /edit/ })).toHaveCount(0)
  // Signed in, on the plan, not a co-host.
  await signIn(context, baseURL!)
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByText("the lake house").first()).toBeVisible()
  await expect(page.getByRole("link", { name: /edit/ })).toHaveCount(0)
  await page.goto(`/start/stops?plan=${TRIP_ID}`)
  await expect(page.getByRole("heading", { name: "you can’t edit this one" })).toBeVisible()
})

/* Part 2: who added a stop, and "co-hosting" on home. */

const credited = [
  { activity_id: HOUSE, itinerary_id: TRIP_ID, added_by: null, edited_by: JORDAN },
  { activity_id: TACOS, itinerary_id: TRIP_ID, added_by: MAYA, edited_by: null },
]
const creditsAsked = async () => (await mock()).log.filter((l) => l.table === "plan_stop_credits").length

test("the owner sees who added a stop and who changed one", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed({ owner: USER_ID, attendees: [{ user_id: MAYA, role: "admin" }, { user_id: JORDAN, role: "admin" }], more: { stop_credits: credited } })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByRole("listitem").filter({ hasText: "tacos" })).toContainText("added by maya")
  await expect(page.getByRole("listitem").filter({ hasText: "the lake house" })).toContainText("edited by jordan")
  await shot(page, "owner-sees-names")
  await largestText(page)
  expect(await noSideways(page)).toBe(true)
  await shot(page, "owner-sees-names-largest-text")
})

test("a guest on the plan sees who added a stop, not who changed one", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed({ owner: OTHER, attendees: [{ user_id: USER_ID, role: "member" }, { user_id: MAYA, role: "admin" }], trip: { show_on_discover: false }, more: { stop_credits: credited } })
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByText("added by maya")).toBeVisible()
  await expect(page.getByText(/edited by/)).toHaveCount(0)
})

test("the public view never shows the names, signed out or signed in", async ({ page, context, baseURL }) => {
  await seed({ owner: OTHER, attendees: [{ user_id: MAYA, role: "admin" }], more: { stop_credits: credited } })
  const publicView = async () => {
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByText("tacos").first()).toBeVisible()
    await expect(page.getByRole("link", { name: "steal this trip" }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText(/added by|edited by/)).toHaveCount(0)
  }
  await publicView()
  await signIn(context, baseURL!)
  await publicView()
  expect(await creditsAsked()).toBe(0)
})

const homeRow = (over: Record<string, unknown>) => ({
  id: TRIP_ID, slug: SLUG, title: "TEST Lake Weekend", kind: "trip", location: "Austin, TX", start_date: "2027-07-02", end_date: "2027-07-03",
  date_tbd: false, share_precise_location: true, is_public: true, is_owner: false, host_name: "sid", stolen_from_name: null, my_answer: null,
  going_names: ["jordan"], going_count: 1, created_at: "2026-12-01T00:00:00Z", cohost: true, ...over,
})

test("home lists what they co-host under co-hosting", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await cohostSeed()
  await mock({ rpc: { home_plans: [homeRow({}), homeRow({ id: OTHER, slug: "mine", title: "TEST my own thing", start_date: "2027-01-08", end_date: "2027-01-08", is_owner: true, cohost: false, host_name: "Tess" })] } })
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("TEST my own thing")
  const section = page.getByRole("region", { name: "co-hosting" })
  await expect(section.getByRole("listitem")).toHaveCount(1)
  await expect(section).toContainText("TEST Lake Weekend")
  await expect(section).toContainText("co-hosting with sid")
  await expect(section.getByText("are you in?")).toHaveCount(0)
  await expect(section.getByRole("button", { name: /delete/ })).toHaveCount(0)
  await shot(page, "home")
  await largestText(page)
  expect(await noSideways(page)).toBe(true)
  await shot(page, "home-largest-text")
})
