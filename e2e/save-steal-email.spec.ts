import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 94: save and steal ask for an email and a date of birth, nothing more.
 *
 * Signed out, "save" and "steal" on someone else's plan show it
 * first. "keep it" asks for an email and a date of birth, and the emailed
 * link comes back with the save or steal done. The last create step offers "just save it",
 * which makes the plan and opens it, with no share sheet.
 * Each test runs at 375px and on desktop.
 */

const TRIP_ID = "94949494-9494-4949-8949-949494949494"
const SLUG = "birthday-dinner-ab94"
const COPY_ID = "95959595-9595-4959-8959-959595959595"
const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"

let visitor = 0
test.beforeEach(async ({ context }) => {
  // Each test is its own visitor to the server's per-address limit.
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${visitor}` })
})

function seed() {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: OWNER, name: "DeShawn", username: "deshawn" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "birthday dinner", kind: "event", location: "Austin, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: OWNER, is_public: true,
          show_on_discover: true, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
        },
      ],
      activities: ["drinks", "dinner", "cake"].map((title, i) => ({
        id: `efefefef-efef-4fef-8fef-efefefefef9${i}`, itinerary_id: TRIP_ID, user_id: OWNER, title,
        start_time: `2027-03-06T0${i + 1}:30:00+00:00`, order_index: i, day: null, location: null, description: null,
      })),
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "DeShawn", avatar_url: null, profile_open: true }],
      steal_itinerary: COPY_ID,
      toggle_save: [{ is_saved: true }],
    },
  )
}

/** The sign-in link in the newest email to this address. */
async function emailedLink(to: string): Promise<string> {
  const { emails } = await mock()
  const mail = [...emails].reverse().find((m) => [m.to].flat().includes(to))
  expect(mail, `an email to ${to}`).toBeTruthy()
  const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(mail!.html)?.[1]
  expect(href).toBeTruthy()
  return href!.replace(/&amp;/g, "&")
}

const rpcCalls = async (name: string) => (await mock()).log.filter((l) => l.method === "RPC" && l.table === name)

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

/** The plan shows first, with nothing asked. "keep it" opens the two fields. */
async function keepIt(page: Page, heading: string) {
  const first = page.getByRole("region", { name: heading })
  await expect(first).toBeVisible({ timeout: 20_000 })
  await expect(first.getByText("birthday dinner")).toBeVisible()
  await expect(first.getByText("cake")).toBeVisible()
  await expect(page.locator("main input")).toHaveCount(0)
  await page.getByRole("button", { name: "keep it" }).click()
}

/** An email address and a date of birth; no password or name, all lowercase, nothing off the side. */
async function expectTwoFields(page: Page, heading: string) {
  const step = page.getByRole("region", { name: heading })
  await expect(step).toBeVisible({ timeout: 20_000 })
  await expect(step.locator("input")).toHaveCount(2)
  await expect(step.getByText("your email, and your date of birth. tinerary is 18 and over.")).toBeVisible()
  await expect(step.getByLabel("date of birth")).toBeVisible()
  await expect(step.getByLabel("email")).toHaveAttribute("type", "email")
  await expect(step.locator('input[type="password"], input[type="checkbox"], select')).toHaveCount(0)
  const text = (await step.innerText()).replace(/Apple|Google/g, "")
  expect(text).toBe(text.toLowerCase())
  await largestText(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: `test-results/story-94/${heading.replace(/\W+/g, "-")}-largest-text-${test.info().project.name}.png`, fullPage: true })
  await page.reload()
  await page.getByRole("button", { name: "keep it" }).click()
  await expect(step).toBeVisible({ timeout: 20_000 })
}

test("signed out, save shows the plan, then asks for an email and date of birth; the emailed link brings them back with it saved", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SLUG}`)
  await page.getByRole("button", { name: "save", exact: true }).filter({ visible: true }).first().click()
  await page.waitForURL(`**/save/${TRIP_ID}**`)
  expect(new URL(page.url()).pathname).not.toBe("/auth")
  await page.screenshot({ path: `test-results/story-94/save-first-${test.info().project.name}.png`, fullPage: true })
  await keepIt(page, "here’s the plan to save")
  await expectTwoFields(page, "keep it on your list")
  await page.screenshot({ path: `test-results/story-94/save-${test.info().project.name}.png`, fullPage: true })

  await page.getByLabel("email").fill("New.Saver@Example.com")
  await page.getByLabel("date of birth").pressSequentially("07042001")
  await expect(page.getByLabel("date of birth")).toHaveValue("07/04/2001")
  await page.getByRole("button", { name: "save it" }).click()
  // Story 94: a new address is not signed in on the spot either.
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  expect((await page.context().cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  expect(await rpcCalls("toggle_save")).toHaveLength(0)
  await page.goto(await emailedLink("new.saver@example.com"))
  await page.waitForURL(`**/p/${SLUG}`, { timeout: 20_000 })
  const saves = await rpcCalls("toggle_save")
  expect(saves).toHaveLength(1)
  expect(saves[0].body.itinerary_uuid).toBe(TRIP_ID)
  const account = (await mock()).users.find((u) => u.email === "new.saver@example.com")
  expect(account, "an account for the address").toBeTruthy()
  expect(saves[0].body.user_uuid).toBe(account!.id)
})

test("signed out, steal shows the copy, then asks for an email and date of birth; the emailed link opens the new copy", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SLUG}`)
  await page.getByRole("link", { name: "steal this event" }).filter({ visible: true }).first().click()
  await page.waitForURL(`**/steal/${TRIP_ID}`)
  await expect(page.getByRole("region", { name: "here’s your copy" })).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: `test-results/story-94/steal-first-${test.info().project.name}.png`, fullPage: true })
  await keepIt(page, "here’s your copy")
  await expectTwoFields(page, "keep your copy")
  await page.screenshot({ path: `test-results/story-94/steal-${test.info().project.name}.png`, fullPage: true })

  await page.getByLabel("email").fill("new.stealer@example.com")
  await page.getByLabel("date of birth").pressSequentially("07042001")
  await expect(page.getByLabel("date of birth")).toHaveValue("07/04/2001")
  await page.getByRole("button", { name: "steal it" }).click()
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  expect(await rpcCalls("steal_itinerary")).toHaveLength(0)
  await page.goto(await emailedLink("new.stealer@example.com"))
  await page.waitForURL(new RegExp(`edit=${COPY_ID}`), { timeout: 20_000 })
  const steals = await rpcCalls("steal_itinerary")
  expect(steals).toHaveLength(1)
  expect(steals[0].body.p_source_id).toBe(TRIP_ID)
  // The age is on file, and both ends of the screen are counted, without who it was.
  const { tables, users } = await mock()
  const account = users.find((u) => u.email === "new.stealer@example.com")!
  expect(tables.profiles.find((p) => p.id === account.id).date_of_birth).toBe("2001-07-04")
  expect(tables.growth_events).toEqual([expect.objectContaining({ event_type: "steal_finished", itinerary_id: TRIP_ID })])
  expect((await rpcCalls("log_growth_event")).map((c) => c.body.p_event_type)).toContain("steal_tapped")
})

test("under 18, or with no date, there is no account, no email and nothing kept", async ({ page }) => {
  await seed()
  await page.goto(`/steal/${TRIP_ID}`)
  await page.getByRole("button", { name: "keep it" }).click()
  await page.getByLabel("email").fill("young@example.com")
  await page.getByRole("button", { name: "steal it" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "like 07/04/2001" })).toBeVisible()
  await page.getByLabel("date of birth").fill(`01/01/${new Date().getFullYear() - 16}`)
  await page.getByRole("button", { name: "steal it" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "tinerary is 18 and over" })).toBeVisible()
  const { users, emails, tables } = await mock()
  expect(users.some((u) => u.email === "young@example.com")).toBe(false)
  expect(emails).toHaveLength(0)
  expect(tables.growth_events ?? []).toHaveLength(0)
})

test("leaving the screen leaves no account and no plan", async ({ page }) => {
  await seed()
  await page.goto(`/steal/${TRIP_ID}`)
  const before = (await mock()).users.length
  await page.getByRole("button", { name: "keep it" }).click()
  await page.getByLabel("email").fill("changed.mind@example.com")
  await page.getByRole("link", { name: "back to the plan" }).click()
  await page.waitForURL(/\/(event|p)\//)
  const { users, tables, emails } = await mock()
  expect(users).toHaveLength(before)
  expect(tables.itineraries).toHaveLength(1)
  expect(emails).toHaveLength(0)
  expect(await rpcCalls("steal_itinerary")).toHaveLength(0)
})

test("an email that already has an account: nobody is signed in on the spot, and the emailed link saves it", async ({ page, browser, baseURL }) => {
  await seed()
  await page.goto(`/save/${TRIP_ID}?back=${encodeURIComponent(`/p/${SLUG}`)}`)
  await page.getByRole("button", { name: "keep it" }).click()
  await page.getByLabel("email").fill("tester@example.com")
  await page.getByLabel("date of birth").fill("07/04/2001")
  await page.getByRole("button", { name: "save it" }).click()
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible()
  expect((await page.context().cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  expect(await rpcCalls("toggle_save")).toHaveLength(0)

  const other = await browser.newContext({ baseURL, viewport: page.viewportSize()! })
  const phone = await other.newPage()
  await phone.goto(await emailedLink("tester@example.com"))
  await phone.waitForURL(`**/p/${SLUG}`, { timeout: 20_000 })
  const saves = await rpcCalls("toggle_save")
  expect(saves).toHaveLength(1)
  expect(saves[0].body).toMatchObject({ user_uuid: USER_ID, itinerary_uuid: TRIP_ID })
  await other.close()
})

test("saving a plan that is already saved never un-saves it", async ({ page, context, baseURL }) => {
  await seed()
  await mock({ seed: { saved_itineraries: [{ user_id: USER_ID, itinerary_id: TRIP_ID, type: "save" }] } })
  await signIn(context, baseURL!)
  await page.goto(`/save/${TRIP_ID}?back=${encodeURIComponent(`/p/${SLUG}`)}`)
  await page.waitForURL(`**/p/${SLUG}`, { timeout: 20_000 })
  expect(await rpcCalls("toggle_save")).toHaveLength(0)
})

test("the email step only ever sends people back to a save or steal page", async ({ request }) => {
  await seed()
  const res = await request.post("/api/auth/continue", { data: { email: "someone@example.com", next: "/dashboard" } })
  expect(res.status()).toBe(400)
  expect((await mock()).users.find((u) => u.email === "someone@example.com")).toBeUndefined()
})

async function buildPlan(page: Page, title = "Solo Lunch") {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill(title)
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("Tacos at Veracruz")
  await page.locator("#plan-title").focus()
}

test("signed in, the last step offers add people and just save it; just save it opens the plan", async ({ page, context, baseURL }) => {
  await resetMock()
  await signIn(context, baseURL!)
  await buildPlan(page)
  await expect(page.getByRole("button", { name: "add people" }).filter({ visible: true })).toBeVisible()
  const justSave = page.getByRole("button", { name: "just save it" }).filter({ visible: true })
  await expect(justSave).toBeVisible()
  await page.screenshot({ path: `test-results/story-94/last-step-${test.info().project.name}.png`, fullPage: true })
  await largestText(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: `test-results/story-94/last-step-largest-text-${test.info().project.name}.png`, fullPage: true })

  await justSave.click()
  await page.waitForURL(/\/(p|event)\//, { timeout: 20_000 })
  await expect(page.getByRole("heading", { name: "add your people" })).toHaveCount(0)
  const made = (await mock()).tables.itineraries ?? []
  expect(made).toHaveLength(1)
  expect(made[0].title).toBe("Solo Lunch")
  expect(made[0].user_id).toBe(USER_ID)
})

test("signed out, just save it asks for an email only; the emailed link opens the plan", async ({ page }) => {
  await resetMock()
  await buildPlan(page, "Solo Hike")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  const gate = page.getByRole("region", { name: "where should we save it?" })
  await expect(gate.locator("input")).toHaveCount(1)
  await gate.getByLabel("email").fill("solo@example.com")
  await gate.getByRole("button", { name: "save it" }).click()
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  expect((await mock()).tables.itineraries ?? []).toHaveLength(0)
  await page.goto(await emailedLink("solo@example.com"))
  // A new account names itself first (story 70) only when sending; saving goes straight to the plan.
  await page.waitForURL(/\/(p|event)\//, { timeout: 20_000 })
  await expect(page.getByRole("heading", { name: "add your people" })).toHaveCount(0)
  const made = (await mock()).tables.itineraries ?? []
  expect(made).toHaveLength(1)
  expect(made[0].title).toBe("Solo Hike")
})
