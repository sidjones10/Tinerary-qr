import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 69: "before a visitor has answered: show counts only. After they
 * answer i'm in or maybe: show first names. The owner always sees names.
 * Someone who answered can't sees counts only."
 *
 * Story 91 made everyone holding a plan's share link "on the plan", and for a
 * while that also gave them the names before answering. It no longer does
 * (migration 137): the share link gets counts ("2 in · 1 maybe · 0 can’t")
 * until its holder answers. The readable address gets neither names nor
 * counts. Names that are kept back are not in the HTML or in anything the
 * page fetched; they are not hidden with CSS. And the open answer panel says
 * who made the plan.
 */

const TRIP_ID = "69696969-6969-4696-8696-696969696969"
const OTHER_OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const SLUG = "rooftop-friday-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const HOST = "DeShawn McAllister"
const GUESTS = ["Zofia", "Quentin", "Xiomara"]

function seed(ownerId: string, isPublic = true) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OTHER_OWNER, name: HOST, username: "deshawn" },
      ],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "rooftop friday", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: ownerId, is_public: isPublic, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago" },
      ],
      activities: [{ id: "efefefef-efef-4fef-8fef-efefefefefef", itinerary_id: TRIP_ID, user_id: ownerId, title: "drinks", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: null, description: null }],
      guest_rsvps: [
        { id: "00000000-0000-4000-8000-000000000101", itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000001", first_name: GUESTS[0], response: "going" },
        { id: "00000000-0000-4000-8000-000000000102", itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000002", first_name: GUESTS[1], response: "going" },
        { id: "00000000-0000-4000-8000-000000000103", itinerary_id: TRIP_ID, guest_token: "00000000-0000-4000-8000-000000000003", first_name: GUESTS[2], response: "maybe" },
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: HOST, avatar_url: null, profile_open: true }] },
  )
}

/** Everything the browser is sent from here on: the page and every answer to a fetch. */
function everythingReceived(page: Page) {
  const bodies: Promise<string>[] = []
  page.on("response", (res) => {
    const type = res.headers()["content-type"] ?? ""
    if (/json|html|text|javascript/.test(type)) bodies.push(res.text().catch(() => ""))
  })
  return async () => (await Promise.all(bodies)).join("\n")
}

async function expectNoGuestNames(page: Page, received: () => Promise<string>) {
  await page.waitForLoadState("networkidle")
  const all = (await received()) + (await page.content())
  for (const name of GUESTS) expect(all, `"${name}" reached a browser that is not entitled to it`).not.toContain(name)
}

const whosIn = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "who’s in" }) }).filter({ visible: true })

async function answer(page: Page, choice: string, name: string) {
  await page.getByRole("button", { name: choice, exact: true }).filter({ visible: true }).click()
  await page.getByLabel("your first name").filter({ visible: true }).fill(name)
  await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
}

test.describe("signed out", () => {
  test("story 91: from the readable address, no names and no counts, in the HTML or in any response", async ({ page }) => {
    await seed(OTHER_OWNER)
    const received = everythingReceived(page)
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByText("drinks", { exact: true }).first()).toBeVisible()
    await expectNoGuestNames(page, received)
    await expect(page.getByRole("heading", { name: "who’s in" })).toHaveCount(0)
  })

  test("holding the share link, before answering: counts only, and no name in the HTML or in any response", async ({ page }) => {
    await seed(OTHER_OWNER)
    const received = everythingReceived(page)
    await page.goto(`/p/${SHARE_LINK}`)
    await expect(whosIn(page).getByText("2 in · 1 maybe · 0 can’t", { exact: true })).toBeVisible()
    await expect(whosIn(page).getByText("names show once you’re in or a maybe.")).toBeVisible()
    await expectNoGuestNames(page, received)
    // The line fits the phone, also with every piece of text at twice its size.
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
    const box = await whosIn(page).locator("[data-whos-in=counts]").boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test("a link-only trip gives a stranger no names either", async ({ page, request }) => {
    await seed(OTHER_OWNER, false)
    const received = everythingReceived(page)
    await page.goto(`/p/${SLUG}`)
    await expectNoGuestNames(page, received)
    const html = await (await request.get(`/p/${SLUG}`)).text()
    for (const name of GUESTS) expect(html).not.toContain(name)
  })

  test("after answering can't: still counts only, with nobody else's name", async ({ page }) => {
    await seed(OTHER_OWNER)
    await page.goto(`/p/${SHARE_LINK}`)
    await answer(page, "can’t", "Riley")
    await expect(page.getByText("you can’t make it, Riley").filter({ visible: true })).toBeVisible()
    await expect(whosIn(page).getByText("2 in · 1 maybe · 1 can’t", { exact: true })).toBeVisible()
    // Coming back later, holding the link: still counts only.
    const received = everythingReceived(page)
    await page.reload()
    await expect(whosIn(page).getByText("2 in · 1 maybe · 1 can’t", { exact: true })).toBeVisible()
    await expectNoGuestNames(page, received)
  })

  for (const [choice, done] of [["i’m in", "you’re in, Riley"], ["maybe", "you’re a maybe, Riley"]] as const) {
    test(`after answering ${choice}: first names show`, async ({ page }) => {
      await seed(OTHER_OWNER)
      await page.goto(`/p/${SHARE_LINK}`)
      await answer(page, choice, "Riley")
      await expect(page.getByText(done).filter({ visible: true })).toBeVisible()
      for (const name of GUESTS) await expect(whosIn(page).getByText(new RegExp(name))).toBeVisible()
      await expect(page.getByText("names show once you’re in or a maybe.")).toHaveCount(0)
    })
  }

  for (const [size, height] of [["as it is", 568], ["as it is, on a shorter screen", 520], ["with all text at twice its size", 568]] as const) {
    test(`the open answer panel says who made it, ${size}`, async ({ page }) => {
      await seed(OTHER_OWNER)
      // A short phone (iPhone SE height): where the open panel reaches the "made by" card.
      await page.setViewportSize({ width: page.viewportSize()!.width, height })
      await page.goto(`/p/${SHARE_LINK}`)
      if (size.startsWith("with all text")) await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
      // Story 74: when the answers don't fit a quarter of the screen, the bar is one line that opens them.
      await page.waitForTimeout(250)
      const opener = page.locator("[data-pinned-bar]").getByRole("button", { name: "answer" })
      if (await opener.count()) await opener.click()
      await page.getByRole("button", { name: "i’m in", exact: true }).filter({ visible: true }).click()
      const box = page.getByLabel("your first name").filter({ visible: true })
      await expect(box).toBeVisible()
      // With the panel open, "made by <name>" is on the screen, uncovered, and above the question.
      const seen = await page.evaluate((host) => {
        const out: { top: number; bottom: number; left: number; right: number; covered: boolean }[] = []
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const el = node.parentElement
          if (!el || !(node.textContent ?? "").includes(host)) continue
          const r = el.getBoundingClientRect()
          if (!r.width || r.bottom <= 0 || r.top >= innerHeight) continue
          const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2)
          out.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, covered: !hit || !(el === hit || el.contains(hit) || hit.contains(el)) })
        }
        return out
      }, HOST)
      const clear = seen.filter((s) => !s.covered && s.left >= 0 && s.right <= page.viewportSize()!.width + 1)
      expect(clear.length, `"${HOST}" is not readable while the answer panel is open: ${JSON.stringify(seen)}`).toBeGreaterThan(0)
      // The question itself (not the bar's one-line summary of it, which the open panel covers).
      const asked = page.locator("[data-question]").filter({ visible: true })
      await expect(asked).toHaveCount(1)
      const question = await asked.boundingBox()
      expect(clear.some((s) => s.bottom <= question!.y + 1), "who made it should come before the question").toBe(true)
      // The three answers keep their whole label.
      for (const label of ["i’m in", "maybe", "can’t"]) {
        const fits = await page.getByRole("button", { name: label, exact: true }).filter({ visible: true }).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
        expect(fits, `"${label}" is cut off`).toBe(true)
      }
      const pressed = await box.boundingBox()
      expect(pressed!.x).toBeGreaterThanOrEqual(0)
      expect(pressed!.x + pressed!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    })
  }
})

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("the person who made it always sees names", async ({ page }) => {
    await seed(USER_ID)
    await page.goto(`/p/${SHARE_LINK}`)
    for (const name of GUESTS) await expect(whosIn(page).getByText(new RegExp(name)).first()).toBeVisible()
    await expect(page.getByText("names show once you’re in or a maybe.")).toHaveCount(0)
  })

  test("someone else holding the share link gets counts until they answer", async ({ page }) => {
    await seed(OTHER_OWNER)
    const received = everythingReceived(page)
    await page.goto(`/p/${SHARE_LINK}`)
    await expect(whosIn(page).getByText("2 in · 1 maybe · 0 can’t", { exact: true })).toBeVisible()
    await expectNoGuestNames(page, received)
  })

  test("someone else on the readable address gets no name in any response (story 91)", async ({ page }) => {
    await seed(OTHER_OWNER)
    const received = everythingReceived(page)
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByText("drinks", { exact: true }).first()).toBeVisible()
    await expectNoGuestNames(page, received)
  })
})
