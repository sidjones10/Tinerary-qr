import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { mock, openEmailedLink, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 62: new trips and events default to public.
 *
 * - A new account's new plan is public; a private account's is private.
 * - The setting is shown in plain words with a one-tap switch on the last
 *   create step and on the "ready to share" screen.
 * - Switching an account to private asks what to do with plans already on
 *   discover.
 * - A visitor to a public plan never gets the packing list, expenses or names.
 * Each test runs at 375px and on desktop.
 */

const PUBLIC_NOTE = "it’s public. anyone can find it on discover and steal it."
const PRIVATE_NOTE = "it’s private. only people with the link can see it."

let visitor = 0
test.beforeEach(async ({ context }) => {
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${visitor}` })
})

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function shot(page: Page, name: string) {
  const dir = process.env.STORY_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: `${dir}/${name}-${test.info().project.name}.png`, fullPage: false })
}

async function buildPlan(page: Page) {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("taco tuesday")
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("tacos at la gloria")
  await page.locator("#plan-title").focus()
}

const CHOICE = { public: "anyone with the link or on discover", private: "only people i add" }
const choice = (page: Page, name: "public" | "private") =>
  page.getByRole("group", { name: "who can see it" }).filter({ visible: true }).getByRole("button", { name: CHOICE[name] })

test("a new account's new plan is public, shown on the last step and the ready screen", async ({ page }) => {
  await resetMock()
  await buildPlan(page)
  await expect(choice(page, "public")).toHaveAttribute("aria-pressed", "true")
  await expect(choice(page, "private")).toHaveAttribute("aria-pressed", "false")
  await page.getByRole("button", { name: "add people" }).click()
  await page.getByLabel("email").fill("new-person@example.com")
  await page.getByRole("button", { name: "add people" }).click()
  await openEmailedLink(page, "new-person@example.com")
  const name = page.getByLabel("what should your friends call you?")
  await expect(name).toBeVisible({ timeout: 20_000 })
  await name.fill("Rae")
  await page.getByRole("button", { name: "save", exact: true }).click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible()

  const made = (await mock()).tables.itineraries
  expect(made).toHaveLength(1)
  expect(made[0].show_on_discover).toBe(true)
  expect(made[0].is_public).toBe(true)
  await expect(page.getByText(PUBLIC_NOTE).filter({ visible: true })).toBeVisible()
  await shot(page, "ready-public")

  // One tap to private, and back.
  await page.getByRole("button", { name: "make it private" }).click()
  await expect(page.getByText(PRIVATE_NOTE).filter({ visible: true })).toBeVisible()
  await expect.poll(async () => (await mock()).tables.itineraries[0].show_on_discover).toBe(false)
  await page.getByRole("button", { name: "make it public" }).click()
  await expect(page.getByText(PUBLIC_NOTE).filter({ visible: true })).toBeVisible()
  await expect.poll(async () => (await mock()).tables.itineraries[0].show_on_discover).toBe(true)

  await largestText(page)
  const flip = page.getByRole("button", { name: "make it private" })
  await flip.scrollIntoViewIfNeeded()
  await expect(flip).toBeVisible()
  const box = (await flip.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  await shot(page, "ready-public-largest-text")
})

test("a private account's new plan starts private", async ({ page, context, baseURL }) => {
  await resetMock(0, {}, { account_is_private: true })
  await signIn(context, baseURL!)
  await buildPlan(page)
  await expect(choice(page, "private")).toHaveAttribute("aria-pressed", "true")
  await shot(page, "editor-private-account")
  await page.getByRole("button", { name: "add people" }).filter({ visible: true }).first().click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  const made = (await mock()).tables.itineraries
  expect(made).toHaveLength(1)
  expect(made[0].show_on_discover).toBe(false)
  await expect(page.getByText(PRIVATE_NOTE).filter({ visible: true })).toBeVisible()
})

test("an account that is not private starts public when signed in, and the owner's pick wins", async ({ page, context, baseURL }) => {
  await resetMock(0, {}, { account_is_private: false })
  await signIn(context, baseURL!)
  await buildPlan(page)
  await expect(choice(page, "public")).toHaveAttribute("aria-pressed", "true")
  await choice(page, "private").click()
  await expect(choice(page, "private")).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "add people" }).filter({ visible: true }).first().click()
  await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
  expect((await mock()).tables.itineraries[0].show_on_discover).toBe(false)
})

test("switching an account to private asks about plans already on discover", async ({ page, context, baseURL }) => {
  await resetMock(
    0,
    {
      itineraries: [
        { id: "62626262-6262-4262-8262-000000000001", user_id: USER_ID, title: "lake day", kind: "trip", is_public: true, show_on_discover: true },
        { id: "62626262-6262-4262-8262-000000000002", user_id: USER_ID, title: "taco tuesday", kind: "event", is_public: true, show_on_discover: true },
        { id: "62626262-6262-4262-8262-000000000003", user_id: USER_ID, title: "quiet one", kind: "event", is_public: true, show_on_discover: false },
      ],
    },
    { account_is_private: false, set_private_account: 2 },
  )
  await signIn(context, baseURL!)
  await page.goto("/settings?section=privacy")
  const toggle = page.getByRole("switch", { name: "private account" })
  await expect(toggle).toBeEnabled({ timeout: 20_000 })
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await toggle.click()
  const question = page.getByRole("alertdialog", { name: "2 of your trips and events are public. make them private?" })
  await expect(question).toBeVisible()
  // Nothing was saved or changed just by asking.
  expect((await mock()).log.filter((l) => l.table === "set_private_account")).toHaveLength(0)
  await shot(page, "settings-question")
  await largestText(page)
  await shot(page, "settings-question-largest-text")

  await question.getByRole("button", { name: "keep them public" }).click()
  await expect.poll(async () => (await mock()).log.filter((l) => l.table === "set_private_account").map((l) => l.body)).toEqual([
    { p_private: true, p_make_plans_private: false },
  ])
  await expect(page.getByRole("switch", { name: "private account" })).toHaveAttribute("aria-checked", "true")
})

test("a visitor to a public plan gets no packing list, expenses or names from the invite route", async ({ context, baseURL, request }) => {
  const TRIP = "62626262-6262-4262-8262-0000000000aa"
  const OWNER = "62626262-6262-4262-8262-0000000000bb"
  await resetMock(0, {
    profiles: [
      { id: USER_ID, name: "Tess", username: "tess_t" },
      { id: OWNER, name: "Maya", username: "maya" },
    ],
    itineraries: [{ id: TRIP, user_id: OWNER, title: "maya turns 30", kind: "event", is_public: true, show_on_discover: true, start_date: "2027-03-05" }],
    packing_items: [{ id: "62626262-6262-4262-8262-0000000000c1", itinerary_id: TRIP, name: "gift", user_id: OWNER }],
    expenses: [{ id: "62626262-6262-4262-8262-0000000000c2", itinerary_id: TRIP, title: "cake", amount: 60 }],
    itinerary_attendees: [{ id: "62626262-6262-4262-8262-0000000000c3", itinerary_id: TRIP, user_id: OWNER, role: "owner" }],
  })
  await signIn(context, baseURL!)
  const cookies = await context.cookies()
  const res = await request.get(`/api/itineraries/${TRIP}/invite-view`, {
    headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") },
  })
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.itinerary.title).toBe("maya turns 30")
  expect(body.packingItems).toEqual([])
  expect(body.expenses).toEqual([])
  expect(body.attendees).toEqual([])
  expect(JSON.stringify(body)).not.toContain("gift")
})
