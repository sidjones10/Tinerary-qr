import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { MOCK_URL } from "./mock-supabase.mjs"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 120: one person, one answer. Someone answers with a first name, then
 * signs in on the same phone; someone opens a co-host's link signed out, then
 * makes an account. The rules themselves are tested on the real functions in
 * __tests__/db/one-answer-db.test.ts.
 */
const TRIP_ID = "20120120-1201-4120-8120-120120120120"
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const SID = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const NEW = "new.person@example.com"

const seed = (owner = SID, more: Record<string, any[]> = {}) =>
  resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: SID, name: "sid", username: "sid" },
      ],
      itineraries: [
        { id: TRIP_ID, slug: "test-one-answer", title: "TEST Lake Weekend", kind: "trip", location: "Austin, TX", start_date: "2027-07-02", end_date: "2027-07-03", date_tbd: false, user_id: owner, is_public: true, show_on_discover: true, timezone: "America/Chicago" },
      ],
      activities: [{ id: "20120120-1201-4120-8120-000000000001", itinerary_id: TRIP_ID, user_id: owner, title: "the lake house", start_time: null, order_index: 0, day: "Day 1", location: "Austin, TX", description: null }],
      ...more,
    },
    { trip_exists: true, trip_owner_card: [{ name: owner === SID ? "sid" : "Tess", avatar_url: null, profile_open: true }] },
  )

const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true })

async function answer(page: Page, words: string, name: string) {
  const button = page.getByRole("button", { name: words, exact: true }).filter({ visible: true })
  await button.first().click()
  await page.getByLabel("your first name").filter({ visible: true }).fill(name)
  await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
}

/** Every "are you in?" this page ever draws from now on, however briefly. */
async function watchForTheQuestion(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { asked: number; signedIn: () => boolean }
    w.asked = 0
    new MutationObserver(() => {
      if (document.querySelector("[data-question]") || /are you in\?/.test(document.body?.innerText ?? "")) w.asked++
    }).observe(document, { childList: true, subtree: true })
  })
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: number }).asked)

/** Makes an account with this address, and opens the link emailed to it in this browser. */
async function makeAccount(page: Page, email: string, next: string) {
  const headers = { "content-type": "application/json" }
  await page.request.post(`${MOCK_URL}/auth/v1/admin/users`, { headers, data: { email, user_metadata: { name: "" } } })
  const link = await (await page.request.post(`${MOCK_URL}/auth/v1/admin/generate_link`, { headers, data: { email } })).json()
  await page.goto(`/auth/confirm?token_hash=${link.hashed_token}&type=magiclink&next=${encodeURIComponent(next)}`)
  await page.waitForURL(/\/p\//)
}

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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
}
async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-120", { recursive: true })
  await page.screenshot({ path: `test-results/story-120/${name}-${test.info().project.name}.png` })
}

test("answer as a guest, sign in on the same phone: one row, the same answer and time", async ({ page, context, baseURL }) => {
  await seed()
  await page.goto(`/p/${SHARE_LINK}`)
  await answer(page, "maybe", "Tessa")
  await expect(shown(page, "you’re a maybe, Tessa")).toBeVisible()
  const [given] = (await mock()).tables.guest_rsvps

  await signIn(context, baseURL!)
  await watchForTheQuestion(page)
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(shown(page, "you’re a maybe, Tess")).toBeVisible()
  expect(await asked(page)).toBe(0)
  const { tables } = await mock()
  expect(tables.guest_rsvps).toEqual([])
  expect(tables.itinerary_invitations).toHaveLength(1)
  expect(tables.itinerary_invitations[0]).toMatchObject({ invitee_id: USER_ID, status: "tentative", updated_at: given.updated_at, joined_via: "share_link" })
  await shot(page, "signed-in")
  await largestText(page)
  await shot(page, "signed-in-largest-text")

  // Coming back changes nothing, and they can still change their mind.
  await page.reload()
  await expect(shown(page, "you’re a maybe, Tess")).toBeVisible()
  expect((await mock()).tables.itinerary_invitations).toHaveLength(1)
})

test("a new account with no name keeps the one they typed", async ({ page }) => {
  await seed()
  await page.goto(`/p/${SHARE_LINK}`)
  await answer(page, "i’m in", "Priya")
  await expect(shown(page, "you’re in, Priya")).toBeVisible()
  await makeAccount(page, NEW, `/p/${SHARE_LINK}`)
  await expect(shown(page, "you’re in, Priya")).toBeVisible()
  const { tables } = await mock()
  expect(tables.guest_rsvps).toEqual([])
  expect(tables.itinerary_invitations).toHaveLength(1)
})

test("landing anywhere else after signing in moves the answer too", async ({ page, context, baseURL }) => {
  await seed()
  await page.goto(`/p/${SHARE_LINK}`)
  await answer(page, "i’m in", "Tess")
  await expect(shown(page, "you’re in, Tess")).toBeVisible()
  await signIn(context, baseURL!)
  await page.goto("/settings")
  await expect.poll(async () => (await mock()).tables.itinerary_invitations?.length ?? 0).toBe(1)
  expect((await mock()).tables.guest_rsvps).toEqual([])
})

test("open a co-host's link signed out, make an account: in, one row, never asked", async ({ page }) => {
  await seed(SID, { cohost_invites: [{ id: "20120120-1201-4120-8120-000000000401", itinerary_id: TRIP_ID, email: NEW }] })
  await page.goto(`/p/${SHARE_LINK}?cohost=1`)
  await expect(page.locator("[data-cohost-bar]")).toContainText("sid made you a co-host. sign in to edit.")
  await watchForTheQuestion(page)
  await makeAccount(page, NEW, `/p/${SHARE_LINK}?cohost=1`)
  await expect(page.getByRole("link", { name: "edit stops" })).toBeVisible()
  await expect(shown(page, /^you’re in/)).toBeVisible()
  expect(await asked(page)).toBe(0)
  const { tables } = await mock()
  expect(tables.guest_rsvps ?? []).toEqual([])
  expect(tables.itinerary_invitations).toHaveLength(1)
  expect(tables.itinerary_invitations[0]).toMatchObject({ status: "accepted", updated_at: tables.cohost_invites[0].claimed_at })
  await shot(page, "co-host")
  await largestText(page)
  await shot(page, "co-host-largest-text")
})

test("the owner sees a guest and an account with one first name marked, and can remove the guest", async ({ page, context, baseURL }) => {
  const MAYA = "abababab-abab-4bab-8bab-abababababab"
  await seed(USER_ID, {
    itinerary_invitations: [{ id: "20120120-1201-4120-8120-000000000501", itinerary_id: TRIP_ID, invitee_id: MAYA, status: "accepted", joined_via: "share_link" }],
    guest_rsvps: [
      { id: "20120120-1201-4120-8120-000000000601", itinerary_id: TRIP_ID, guest_token: "20120120-1201-4120-8120-000000000701", first_name: "maya", response: "going", joined_via: "share_link" },
      { id: "20120120-1201-4120-8120-000000000602", itinerary_id: TRIP_ID, guest_token: "20120120-1201-4120-8120-000000000702", first_name: "Dev", response: "going", joined_via: "share_link" },
    ],
  })
  await mock({ seed: { profiles: [{ id: MAYA, name: "Maya Reyes", username: "mayar" }] } })
  await signIn(context, baseURL!)
  await page.goto(`/p/${SHARE_LINK}`)
  const rows = page.getByRole("list", { name: "answers", exact: true }).getByRole("listitem")
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: "possible duplicate" })).toHaveCount(2)
  await expect(rows.filter({ hasText: "Dev" })).not.toContainText("possible duplicate")
  const note = page.getByText(/^2 answers use the same name from different devices\. both are kept; remove one if it’s the same person\./)
  await note.scrollIntoViewIfNeeded()
  await shot(page, "same-name")
  await largestText(page)
  await note.scrollIntoViewIfNeeded()
  await shot(page, "same-name-largest-text")
  await page.reload()
  const guest = rows.filter({ hasText: /^maya/ })
  await guest.getByRole("button", { name: /^remove/ }).click()
  await guest.getByRole("button", { name: /^yes, remove/ }).click()
  await expect(rows).toHaveCount(2)
  await expect(page.getByText("possible duplicate")).toHaveCount(0)
})

test("removing a co-host's answer keeps them a co-host, and the list says so", async ({ page, context, baseURL }) => {
  const IRENA = "abababab-abab-4bab-8bab-abababababab"
  await seed(USER_ID, {
    itinerary_invitations: [{ id: "20120120-1201-4120-8120-000000000501", itinerary_id: TRIP_ID, invitee_id: IRENA, status: "accepted", joined_via: "owner" }],
    itinerary_attendees: [{ id: "20120120-1201-4120-8120-000000000801", itinerary_id: TRIP_ID, user_id: IRENA, role: "admin", only_cohost: false }],
  })
  await mock({ seed: { profiles: [{ id: IRENA, name: "irena", username: "irena" }] } })
  await signIn(context, baseURL!)
  await page.goto(`/p/${SHARE_LINK}`)
  const rows = page.getByRole("list", { name: "answers", exact: true }).getByRole("listitem")
  const cohosts = page.getByRole("list", { name: "co-hosts", exact: true }).getByRole("listitem")
  await expect(rows).toHaveCount(1)
  await expect(rows).not.toContainText("no answer")
  await rows.getByRole("button", { name: /^remove/ }).click()
  await rows.getByRole("button", { name: /^yes, remove/ }).click()
  await expect(rows).toHaveText("irena · co-host, no answer")
  await expect(rows.getByRole("button")).toHaveCount(0)
  await expect(cohosts).toHaveCount(1)
  expect((await mock()).tables.itinerary_attendees[0].role).toBe("admin")
  await rows.scrollIntoViewIfNeeded()
  await shot(page, "co-host-no-answer")
  await largestText(page)
  await rows.scrollIntoViewIfNeeded()
  await shot(page, "co-host-no-answer-largest-text")

  // Then the co-hosting: gone from both lists without a reload.
  await page.reload()
  await cohosts.getByRole("button", { name: /^remove/ }).click()
  await cohosts.getByRole("button", { name: /^yes, remove/ }).click()
  await expect(cohosts).toHaveCount(0)
  await expect(rows).toHaveCount(0)
})
