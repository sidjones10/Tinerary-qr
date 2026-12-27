import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 116: under the stops, what other people put in public plans for the
 * same place, added in one tap. Which plans may answer is tested on the real
 * rules in __tests__/db/suggested-stops-db.test.ts.
 */
const [PICKS, MAYA] = ["abababab-abab-4bab-8bab-abababababab", "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"]
const id = (n: number) => `11611611-0000-4000-8000-${String(n).padStart(12, "0")}`
const DRAFT = id(50)
const TRIP = id(60)
const card = (n: number, title: string, location: string, author = PICKS, name = "tinerary picks") => ({
  id: id(n), slug: `plan-${n}-ab12`, title, kind: "trip", start_date: null, end_date: null, date_tbd: true, location, share_precise_location: true,
  image_url: null, author_id: author, author_name: name, author_username: "x", author_avatar_url: null, steals: 0, saves: 0, saved: false, stop_count: 11, first_stops: ["Boulenc"],
})
const CARDS = [card(1, "oaxaca food tour", "Oaxaca, Mexico"), card(2, "a week in oaxaca", "Oaxaca", MAYA, "maya"), card(3, "paris", "Paris, France")]
const row = (plan: number, title: string, day_number: number, area = "Oaxaca") => ({ plan_id: id(plan), title, area, day_number, weekday: null, clock: null })
const ROWS = [
  row(1, "Breakfast at Boulenc", 1), row(1, "Mercado Benito Juárez", 1), row(1, "Mezcaloteca", 1), row(1, "Tlayudas El Negro", 1), row(1, "Memelas Doña Vale", 2),
  row(1, "Itanoní", 2), row(1, "Walk Jalatlaco", 2), row(1, "Mole at Las Quince Letras", 2), row(1, "Tlacolula Sunday market", 3, "Tlacolula de Matamoros, Oaxaca"), row(1, "Tlayudas Libres Doña Martha", 3),
  row(2, "mezcaloteca", 2), row(2, "Hierve el Agua", 3), row(2, "Dinner", 1), row(2, "Airport", 1),
]
const stop = (n: number, name: string) => ({ id: `s${n}`, name, time: "", address: "", note: "" })
const plan = (over = {}) => ({
  kind: "trip", title: "TEST oaxaca", date: "2027-03-05", place: "Oaxaca, Mexico", visibility: "private", cover: "", starter: null,
  days: [{ id: "d1", stops: [stop(1, "boulenc"), stop(2, "mercado 20 de noviembre")] }, { id: "d2", stops: [] }, { id: "d3", stops: [stop(3, "farewell coffee")] }], ...over,
})
const GONE = { __error: { code: "PGRST202", message: "not here yet" } }
const PROFILES = [{ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" }, { id: PICKS, name: "tinerary picks", username: "picks" }, { id: MAYA, name: "maya", username: "maya" }]

async function seed(draft = plan(), rpc: Record<string, unknown> = {}, tables: Record<string, any[]> = {}) {
  await resetMock(
    0,
    {
      profiles: PROFILES,
      drafts: [{ id: DRAFT, user_id: USER_ID, title: draft.title, type: "trip", is_published: false, is_public: true, start_date: null, end_date: null, activities: [], content: { editor: 2, plan: draft } }],
      ...tables,
    },
    { discover_cards: CARDS, ranked_stops: ROWS, suggested_stops: ROWS, trip_exists: true, resolve_trip_slug: TRIP, ...rpc },
  )
}
const panel = (page: Page) => page.locator('[data-suggested="stops"]')
const rows = (page: Page) => panel(page).locator("li")
const item = (page: Page, name: string) => rows(page).filter({ hasText: name })
const day = (page: Page, n: number) => page.getByRole("region", { name: `day ${n}`, exact: true })
const logged = async (name: string) => (await mock()).log.filter((l) => l.method === "RPC" && l.table === name).map((l) => l.body)
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      el.style.setProperty("font-size", `${styles[i][0] * 2}px`, "important")
      if (styles[i][1].endsWith("px")) el.style.setProperty("line-height", `${parseFloat(styles[i][1]) * 2}px`, "important")
    })
  })
async function shot(page: Page, name: string, of?: string) {
  mkdirSync("test-results/story-116", { recursive: true })
  const path = `test-results/story-116/${name}-${test.info().project.name}.png`
  if (of) await page.locator(of).screenshot({ path })
  else await page.screenshot({ path, fullPage: true })
}

test("stops from other plans, best first; the sunday market sits on the sunday; adding makes an ordinary stop", async ({ page, context, baseURL }) => {
  await seed()
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(panel(page).getByRole("heading")).toHaveText("people who planned Oaxaca added these")
  await expect(rows(page)).toHaveCount(3)
  await expect(rows(page).first()).toContainText("Mezcaloteca")
  await expect(rows(page).first()).toContainText("in 2 plans · from tinerary picks")
  await expect(rows(page).nth(1)).toContainText("Tlacolula Sunday market")
  await expect(rows(page).nth(1)).toContainText("it’s a sunday thing, so it goes on day 3.")
  // Already in the plan, or on anyone's trip.
  for (const gone of ["Boulenc", "Dinner", "Airport"]) await expect(item(page, gone)).toHaveCount(0)
  const link = rows(page).first().getByRole("link")
  await expect(link).toHaveAttribute("href", "/p/plan-1-ab12")
  await expect(link).toHaveAttribute("target", "_blank")
  await shot(page, "1-panel")

  // "more" swaps the three for the next three and never grows the page; after the last comes the first.
  const more = panel(page).getByRole("button", { name: "more" })
  const names = () => rows(page).evaluateAll((all) => all.map((el) => el.getAttribute("data-stop")!))
  const first = await names()
  const seen = new Set(first)
  for (let tap = 0; tap < 3; tap += 1) {
    await more.click()
    await expect(more).toBeFocused()
    await expect(rows(page)).toHaveCount(3)
    for (const name of await names()) seen.add(name)
    if (tap === 1) await shot(page, "4-after-more", '[data-suggested="stops"]')
    if (await item(page, "Hierve el Agua").count()) {
      await expect(item(page, "Hierve el Agua")).toContainText("from maya’s plan")
      await expect(item(page, "Hierve el Agua")).not.toContainText("in 1")
    }
  }
  expect(seen.size).toBe(10)
  expect(seen).toContain("hierve el agua")
  // Ten stops: the fourth three are the last one, then the first two again.
  expect((await names()).slice(1)).toEqual(first.slice(0, 2))

  await page.getByRole("button", { name: "add Tlacolula Sunday market" }).click()
  await expect(panel(page).getByRole("status")).toHaveText("added Tlacolula Sunday market to day 3.")
  await expect(item(page, "Tlacolula")).toHaveCount(0)
  const added = day(page, 3).getByRole("textbox", { name: "day 3 stop 2 name" })
  await expect(added).toHaveValue("Tlacolula Sunday market")
  await expect(rows(page)).toHaveCount(3)
  await expect(rows(page).nth(1)).toContainText("Mezcaloteca")
  await expect(rows(page).nth(2).getByRole("button")).toBeFocused()
  await added.fill("tlacolula, early")
  await day(page, 3).getByRole("button", { name: "details for day 3 stop 2" }).click()
  await expect(day(page, 3).getByLabel("address")).toHaveValue("Tlacolula de Matamoros, Oaxaca")

  await expect.poll(async () => (await mock()).tables.drafts[0].content.plan.days[2].stops[1]).toMatchObject({ name: "tlacolula, early", from: id(1) })
  expect(await logged("log_suggested_stops")).toMatchObject([{ p_event: "shown" }, { p_event: "added", p_from: id(1) }])

  await page.getByRole("button", { name: "just save it" }).click()
  await expect.poll(async () => (await mock()).tables.activities?.find((a) => a.title === "tlacolula, early")).toMatchObject({ day: "Day 3", suggested_from: id(1) })
  expect((await mock()).tables.activities.find((a) => a.title === "boulenc").suggested_from ?? null).toBeNull()
})

test("a plan that goes private stops being suggested, on reload and on a page left open", async ({ page, context, baseURL }) => {
  await seed()
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(rows(page)).toHaveCount(3)
  await mock({ rpc: { ranked_stops: ROWS.filter((r) => r.plan_id !== id(1)) } })
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await expect(rows(page)).toHaveCount(2)
  await mock({ rpc: { discover_cards: [CARDS[2]], ranked_stops: [] } })
  await page.reload()
  await expect(page.locator('[data-suggested="first"]')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
})

test("nobody has planned it: theirs is the first. no place: nothing at all", async ({ page, context, baseURL }) => {
  await seed(plan({ place: "", title: "TEST marfa", days: [{ id: "d1", stops: [stop(1, "prada marfa")] }] }))
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(page.getByLabel("place")).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(page.locator("[data-suggested]")).toHaveCount(0)
  await page.getByLabel("place").fill("Marfa, TX")
  const first = page.locator('[data-suggested="first"]')
  await expect(first.getByRole("heading")).toHaveText("the first Marfa plan on tinerary is yours.")
  await expect(first).toContainText("make it public when you’re done and everyone after you gets your stops.")
  await shot(page, "2-first")
  await page.getByLabel("place").fill("Oaxaca")
  await expect(panel(page)).toBeVisible()
  await expect(first).toHaveCount(0)
})

test("the database's score sets the order, and without scores there are still suggestions", async ({ page, context, baseURL }) => {
  await seed(plan(), { ranked_stops: ROWS.map((r) => ({ ...r, score: r.title === "Itanoní" ? 0.6 : 0.1 })) })
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(rows(page).first()).toContainText("Itanoní")
  await mock({ rpc: { ranked_stops: GONE } })
  await page.reload()
  await expect(rows(page).first()).toContainText("Mezcaloteca")
})

test("a country suggests stops from its towns, and says which town", async ({ page, context, baseURL }) => {
  await seed(plan({ place: "Mexico" }))
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(panel(page).getByRole("heading")).toHaveText("people who planned Mexico added these")
  await expect(rows(page).first()).toContainText("Oaxaca · ")
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await shot(page, "5-country", '[data-suggested="stops"]')
})

test("hide is remembered", async ({ page, context, baseURL }) => {
  await seed()
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await page.getByRole("button", { name: "hide suggested stops" }).click()
  await expect(rows(page).first()).toBeHidden()
  await page.reload()
  const show = page.getByRole("button", { name: "show suggested stops" })
  await expect(show).toHaveAttribute("aria-expanded", "false")
  await expect(rows(page).first()).toBeHidden()
  await show.click()
  await expect(rows(page).first()).toBeVisible()
})

test("signed out, and on an event, it works too", async ({ page }) => {
  await seed()
  await page.goto("/start/plan?type=plan")
  await page.getByLabel("place").fill("Oaxaca")
  await expect(rows(page)).toHaveCount(3)
  await page.getByRole("button", { name: "add Mezcaloteca" }).click()
  await expect(panel(page).getByRole("status")).toHaveText("added Mezcaloteca.")
  await expect(page.getByRole("textbox", { name: "stop 1 name" })).toHaveValue("Mezcaloteca")
})

test("if suggestions can't be read, the editor is as before", async ({ page, context, baseURL }) => {
  await seed(plan(), { ranked_stops: GONE, suggested_stops: GONE })
  await signIn(context, baseURL!)
  await page.goto(`/start/plan?draft=${DRAFT}`)
  await expect(page.getByRole("button", { name: "just save it" })).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(page.locator("[data-suggested]")).toHaveCount(0)
})

test("a co-host gets them too, and the largest text fits", async ({ page, context, baseURL }) => {
  await seed(plan(), { plan_access: { cohost: true } }, {
    itineraries: [{ id: TRIP, slug: "test-oaxaca-ab12", title: "TEST oaxaca", kind: "trip", location: "Oaxaca, Mexico", start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false, user_id: MAYA, is_public: true, show_on_discover: false, timezone: "America/Mexico_City" }],
    activities: [{ id: id(70), itinerary_id: TRIP, user_id: MAYA, title: "boulenc", start_time: null, order_index: 0, day: "Day 1", location: null, description: null }],
  })
  await signIn(context, baseURL!)
  await page.goto(`/start/stops?plan=${TRIP}`)
  await expect(rows(page)).toHaveCount(3)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await largestText(page)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  const outside = await panel(page).evaluate((el) => {
    const edge = el.getBoundingClientRect()
    return [...el.querySelectorAll("*:not(.sr-only)")].filter((c) => c.getBoundingClientRect().right > edge.right + 1).length
  })
  expect(outside).toBe(0)
  await shot(page, "3-largest-text", '[data-suggested="stops"]')
  await page.getByRole("button", { name: "add Mezcaloteca" }).click()
  await page.getByRole("button", { name: "save changes" }).click()
  await expect.poll(async () => (await mock()).tables.activities.find((a) => a.title === "Mezcaloteca")).toMatchObject({ day: "Day 1", suggested_from: id(1) })
})
