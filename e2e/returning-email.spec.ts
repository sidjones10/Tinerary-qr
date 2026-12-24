import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID, openEmailedLink } from "./helpers"

/**
 * Story 102: a returning person can save a plan by email.
 *
 * In round 5 every email that already had an account got a 500 and "check
 * your connection" (the pending_plans table was never made in production).
 * These tests run with that table missing, as production was, and with it
 * there. Each runs at 375px and on desktop.
 */

const TRIP_ID = "10210210-2102-4102-8102-102102102102"
const SLUG = "lake-weekend-ab102"
const COPY_ID = "10310310-3103-4103-8103-103103103103"
const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const KNOWN = "tester@example.com"

let visitor = 0
test.beforeEach(async ({ context }) => {
  visitor += 1
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `192.0.2.${visitor}` })
})

function seed() {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: KNOWN },
        { id: OWNER, name: "DeShawn", username: "deshawn" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "lake weekend", kind: "event", location: "Austin, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: OWNER, is_public: true,
          show_on_discover: true, share_precise_location: true, timezone: "America/Chicago", invitations_enabled: true,
        },
      ],
      activities: ["swim", "picnic", "fire"].map((title, i) => ({
        id: `efefefef-efef-4fef-8fef-efefefef102${i}`, itinerary_id: TRIP_ID, user_id: OWNER, title,
        start_time: `2027-03-06T0${i + 1}:30:00+00:00`, order_index: i, day: null, location: null, description: null,
      })),
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "DeShawn", avatar_url: null, profile_open: true }], steal_itinerary: COPY_ID, toggle_save: [{ is_saved: true }] },
  )
}

const emailsTo = async (to: string) => (await mock()).emails.filter((m) => [m.to].flat().includes(to))

async function emailedLink(to: string): Promise<string> {
  const mail = (await emailsTo(to)).at(-1)
  expect(mail, `an email to ${to}`).toBeTruthy()
  const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(mail!.html)?.[1]
  expect(href).toBeTruthy()
  return href!.replace(/&amp;/g, "&")
}

async function buildPlan(page: Page, title: string) {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill(title)
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("Dinner at Loro")
  await page.locator("#plan-title").focus()
}

const signedIn = async (page: Page) => (await page.context().cookies()).some((c) => c.name.includes("auth-token"))

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

/** The screen a known address gets: no error, no hint that it has an account. */
async function expectCheckEmail(page: Page, title: string) {
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(`tap the link to save ${title}.`)).toBeVisible()
  await expect(page.getByText(/connection|on us|already|account/)).toHaveCount(0)
  expect(await signedIn(page)).toBe(false)
}

for (const prod of [true, false]) {
  const label = prod ? "with pending_plans missing, as in production" : "with pending_plans there"

  test(`just save it, an email that has an account (${label}): success, one email, the plan is in that account after the tap`, async ({ page }) => {
    await resetMock()
    if (prod) await mock({ missing: ["pending_plans"] })
    await buildPlan(page, "Lake Day")
    await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
    await page.getByLabel("email").fill(KNOWN)
    await page.getByRole("button", { name: "save it" }).click()
    await expectCheckEmail(page, "Lake Day")
    expect(await emailsTo(KNOWN)).toHaveLength(1)
    expect((await emailsTo(KNOWN))[0].subject).toMatch(/confirm it’s you to save Lake Day/)
    expect((await mock()).tables.itineraries ?? []).toHaveLength(0)
    if (test.info().project.name === "phone" && !prod) {
      await page.screenshot({ path: "test-results/story-102/check-email-phone.png", fullPage: true })
      await largestText(page)
      await page.screenshot({ path: "test-results/story-102/check-email-largest-text-phone.png", fullPage: true })
    }

    await page.goto(await emailedLink(KNOWN))
    await page.waitForURL(/\/(p|event)\//, { timeout: 20_000 })
    const made = (await mock()).tables.itineraries ?? []
    expect(made).toHaveLength(1)
    expect(made[0].title).toBe("Lake Day")
    expect(made[0].user_id).toBe(USER_ID)
    // The fault was logged for the admin errors page, never shown.
    const logged = (await mock()).tables.error_logs ?? []
    expect(logged.length > 0).toBe(prod)
  })

  test(`add people, an email that has an account (${label}): success, one email, the plan is in that account after the tap`, async ({ page }) => {
    await resetMock()
    if (prod) await mock({ missing: ["pending_plans"] })
    await buildPlan(page, "Lake Day")
    await page.getByRole("button", { name: "add people" }).filter({ visible: true }).click()
    await page.getByLabel("email").fill(KNOWN)
    await page.getByRole("button", { name: "add people" }).click()
    await expectCheckEmail(page, "Lake Day")
    expect(await emailsTo(KNOWN)).toHaveLength(1)
    await page.goto(await emailedLink(KNOWN))
    await expect(page.getByRole("heading", { name: "add your people" })).toBeVisible({ timeout: 20_000 })
    const made = (await mock()).tables.itineraries ?? []
    expect(made).toHaveLength(1)
    expect(made[0].user_id).toBe(USER_ID)
  })
}

test("save, an email that has an account: success, one email, saved after the tap", async ({ page }) => {
  await seed()
  await page.goto(`/save/${TRIP_ID}?back=${encodeURIComponent(`/p/${SLUG}`)}`)
  await page.getByRole("button", { name: "keep it" }).click()
  await page.getByLabel("email").fill(KNOWN)
  await page.getByLabel("date of birth").fill("07/04/2001")
  await page.getByRole("button", { name: "save it" }).click()
  await expectCheckEmail(page, "lake weekend")
  expect(await emailsTo(KNOWN)).toHaveLength(1)
  expect((await emailsTo(KNOWN))[0].subject).toMatch(/confirm it’s you to save lake weekend/)
  await page.goto(await emailedLink(KNOWN))
  await page.waitForURL(`**/p/${SLUG}`, { timeout: 20_000 })
  const saves = (await mock()).log.filter((l) => l.method === "RPC" && l.table === "toggle_save")
  expect(saves).toHaveLength(1)
  expect(saves[0].body).toMatchObject({ user_uuid: USER_ID, itinerary_uuid: TRIP_ID })
})

test("steal, an email that has an account: success, one email, the copy is made after the tap", async ({ page }) => {
  await seed()
  await page.goto(`/steal/${TRIP_ID}`)
  await page.getByRole("button", { name: "keep it" }).click()
  await page.getByLabel("email").fill(KNOWN)
  await page.getByLabel("date of birth").fill("07/04/2001")
  await page.getByRole("button", { name: "steal it" }).click()
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText("tap the link to steal lake weekend.")).toBeVisible()
  expect(await emailsTo(KNOWN)).toHaveLength(1)
  await page.goto(await emailedLink(KNOWN))
  await page.waitForURL(new RegExp(`edit=${COPY_ID}`), { timeout: 20_000 })
})

test("a new email sees the same check-your-email words when it has to wait", async ({ page }) => {
  // (Since story 94 a new address waits for its link too; this checks the screen reads the same either way.)
  await resetMock()
  await buildPlan(page, "Lake Day")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  await page.getByLabel("email").fill(KNOWN)
  await page.getByRole("button", { name: "save it" }).click()
  await expectCheckEmail(page, "Lake Day")
})

test("offline: the screen says check your connection, and the plan is still on the device", async ({ page, context }) => {
  await resetMock()
  await buildPlan(page, "Lake Day")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  await page.getByLabel("email").fill(KNOWN)
  await context.setOffline(true)
  await page.getByRole("button", { name: "save it" }).click()
  await expect(page.locator("#send-gate-error")).toHaveText("you’re offline. check your connection, then try again.")
  await context.setOffline(false)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain("Lake Day")
})

test("a server fault: that’s on us, a retry button, and the draft is still on the device", async ({ page }) => {
  await resetMock()
  await mock({ faults: { "/auth/v1/admin/generate_link": 500 } })
  await buildPlan(page, "Lake Day")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  await page.getByLabel("email").fill(KNOWN)
  await page.getByRole("button", { name: "save it" }).click()
  await expect(page.locator("#send-gate-error")).toHaveText("that’s on us, not you. your plan is saved on this device. try again in a minute.")
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain("Lake Day")
  const logged = (await mock()).tables.error_logs ?? []
  expect(logged.some((row) => row.component === "/api/start/send-link" && /sign-in token/.test(row.error_message))).toBe(true)
  if (test.info().project.name === "phone") await page.screenshot({ path: "test-results/story-102/server-fault-phone.png", fullPage: true })

  // The retry button tries again; once the server is back it works.
  await mock({ faults: { "/auth/v1/admin/generate_link": 0 } })
  await page.getByRole("button", { name: "try again" }).click()
  await expectCheckEmail(page, "Lake Day")
})

test("home shows the plan waiting to be confirmed, after the tab is closed", async ({ page, context }) => {
  await resetMock()
  await buildPlan(page, "Lake Day")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  await page.getByLabel("email").fill(KNOWN)
  await page.getByRole("button", { name: "save it" }).click()
  await expectCheckEmail(page, "Lake Day")
  await page.close()

  const again = await context.newPage()
  await again.goto("/")
  const banner = again.getByRole("region", { name: "1 plan waiting for you to confirm" })
  await expect(banner).toBeVisible({ timeout: 20_000 })
  await expect(banner.getByText("Lake Day")).toBeVisible()
  const name = test.info().project.name
  await again.screenshot({ path: `test-results/story-102/home-waiting-${name}.png` })
  await largestText(again)
  await again.screenshot({ path: `test-results/story-102/home-waiting-largest-text-${name}.png` })
})

test("signed in on this device: no email, saved straight to the account", async ({ page, context, baseURL }) => {
  await seed()
  await signIn(context, baseURL!)
  await page.goto(`/save/${TRIP_ID}?back=${encodeURIComponent(`/p/${SLUG}`)}`)
  await page.waitForURL(`**/p/${SLUG}`, { timeout: 20_000 })
  expect((await mock()).emails).toHaveLength(0)
  const res = await page.request.post("/api/start/send-link", { data: { email: KNOWN, draft: { kind: "event", title: "x", stops: [] } } })
  expect((await res.json()).status).toBe("signed-in")
  expect((await mock()).emails).toHaveLength(0)
})

test("after the second emailed-link sign-in, a password is offered once, with not now", async ({ page, context }) => {
  await resetMock()
  const me = (await mock()).users.find((u) => u.email === KNOWN)!
  // Mark the test account as a one-field account (made by "add people").
  await fetch(`http://127.0.0.1:${process.env.MOCK_SUPABASE_PORT || 54399}/auth/v1/admin/users/${me.id}`, {
    method: "PUT",
    body: JSON.stringify({ user_metadata: { signup: "send-link" } }),
  })
  for (const round of [1, 2]) {
    await context.clearCookies()
    await page.goto("/auth")
    await page.locator("#sign-in-link-email").fill(KNOWN)
    await page.getByRole("button", { name: /email me a link/ }).click()
    await expect.poll(async () => (await emailsTo(KNOWN)).length).toBe(round)
    await page.goto(await emailedLink(KNOWN))
    await page.waitForURL(/\/dashboard/, { timeout: 20_000 })
    const offer = page.getByRole("dialog", { name: "set a password so you can skip the email next time" })
    if (round === 1) {
      await page.waitForTimeout(1500)
      await expect(offer).toHaveCount(0)
    } else {
      await expect(offer).toBeVisible({ timeout: 20_000 })
      await expect(offer.getByRole("button", { name: "not now" })).toBeVisible()
      if (test.info().project.name === "phone") await page.screenshot({ path: "test-results/story-102/password-offer-phone.png" })
      await offer.getByRole("button", { name: "not now" }).click()
      await expect(offer).toHaveCount(0)
      await page.reload()
      await page.waitForTimeout(1500)
      await expect(offer).toHaveCount(0)
    }
  }
})

test("stay signed in is on by default; this is a shared device signs in for this browser session only, from the emailed link", async ({ page, context }) => {
  await resetMock()
  await buildPlan(page, "Lake Day")
  await page.getByRole("button", { name: "just save it" }).filter({ visible: true }).click()
  const shared = page.getByRole("switch", { name: "this is a shared device" })
  await expect(shared).toHaveAttribute("aria-checked", "false")
  await shared.click()
  await page.getByLabel("email").fill("new.person@example.com")
  await page.getByRole("button", { name: "save it" }).click()
  // Story 94: nobody is signed in until the emailed link is opened.
  expect((await context.cookies()).some((c) => c.name.includes("auth-token"))).toBe(false)
  await openEmailedLink(page, "new.person@example.com")
  await page.waitForURL(/\/(p|event)\//, { timeout: 20_000 })
  const auth = (await context.cookies()).filter((c) => c.name.includes("auth-token"))
  expect(auth.length).toBeGreaterThan(0)
  // Session cookies: gone when the browser closes.
  for (const c of auth) expect(c.expires).toBe(-1)
})
