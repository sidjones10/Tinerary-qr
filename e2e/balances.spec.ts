import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 59: balances never say something false. Story 73: a guest who is in
 * sees one plain line, "your share so far: $X" or "nothing has been split
 * with you yet".
 *
 * A trip with $2,270 of expenses showed a guest "everyone's settled up".
 * "settled up" shows only when expenses exist, have been split and every
 * balance is zero. Someone who has not said "i'm in" gets no balance line.
 */

const TRIP_ID = "59595959-5959-4595-8595-595959595959"
const OWNER_ID = "66666666-6666-4666-8666-666666666666"
const JO_ID = "88888888-8888-4888-8888-888888888888"
const SLUG = "lake-weekend-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")

const E = { currency: "USD", date: "2027-02-07", category: "other" }
const UNSPLIT = [
  { id: "e1", title: "Airbnb", amount: 1800, ...E, paid_by: OWNER_ID, splits: [] },
  { id: "e2", title: "Boat", amount: 470, ...E, paid_by: OWNER_ID, splits: [] },
]
const OWNER_AND_JO = [
  {
    id: "e1", title: "Airbnb", amount: 1800, ...E, paid_by: OWNER_ID,
    splits: [{ user_id: OWNER_ID, amount: 900, paid: true }, { user_id: JO_ID, amount: 900, paid: false }],
  },
  { id: "e2", title: "Boat", amount: 470, ...E, paid_by: OWNER_ID, splits: [{ user_id: OWNER_ID, amount: 235, paid: true }, { user_id: JO_ID, amount: 235, paid: false }] },
]
/** The claim itself, not the note that explains what "mark as paid" records. */
const SAYS_SETTLED = /(everyone’s|you’re) settled up/

const PAID_BACK = [{ id: "p1", from: JO_ID, to: OWNER_ID, amount: 1135, at: "2027-02-09T00:00:00Z" }]

interface Setup {
  expenses: unknown[]
  payments?: unknown[]
  /** The viewer's account, or null for a guest with no account. */
  you: string | null
  /** The viewer's own answer, if they gave one. */
  answer: "going" | "maybe" | null
  youGoing?: boolean
  /** What the server says this person is. A visitor gets no money back at all. */
  role?: "group" | "visitor"
}

function seed({ expenses, payments = [], you, answer, youGoing = answer === "going", role = "group" }: Setup) {
  const people = [
    { id: OWNER_ID, name: "Maya", going: true },
    { id: JO_ID, name: "Jo", going: true },
    ...(you && you !== JO_ID ? [{ id: you, name: "Priya", going: youGoing }] : []),
  ]
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Priya", username: "priya" },
        { id: OWNER_ID, name: "Maya", username: "maya" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "Lake weekend", kind: "trip", location: "Canyon Lake, TX",
          start_date: "2027-02-05", end_date: "2027-02-07", date_tbd: false, user_id: OWNER_ID,
          is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago",
        },
      ],
      activities: [],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "Maya", avatar_url: null, profile_open: true }],
      trip_whos_in: [
        { first_name: "Maya", response: "going" },
        ...(answer ? [{ first_name: "Priya", response: answer, is_you: true }] : []),
      ],
      trip_extras: role === "visitor" ? {
        role: "visitor",
        you,
        on_discover: false,
        currency: "USD",
        on: { photos: false, packing: false, expenses: true, comments: false },
      } : {
        role: "group",
        you,
        on_discover: false,
        currency: "USD",
        on: { photos: false, packing: false, expenses: true, comments: false },
        expenses,
        payments,
        people,
        can_add_expense: false,
      },
    },
  )
}

async function open(page: Page) {
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByRole("list", { name: "expenses" })).toBeVisible()
  await expect(page.getByText("$1,800.00").first()).toBeVisible()
}

/** Everything the expenses section says, on both of its tabs. */
async function allOfIt(page: Page): Promise<string> {
  const section = page.locator("section", { has: page.getByRole("heading", { name: "extras" }) })
  let text = await section.innerText()
  const tab = page.getByRole("button", { name: "balances", exact: true })
  if (await tab.count()) {
    await tab.click()
    text += "\n" + (await section.innerText())
  }
  return text.toLowerCase()
}

async function onScreen(page: Page, text: string) {
  const el = page.getByText(text).first()
  await el.scrollIntoViewIfNeeded()
  await expect(el).toBeVisible()
  const box = await el.boundingBox()
  const width = page.viewportSize()!.width
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1)
}

/** Story 73: one plain line about money, and none for anyone who has not answered. */
async function oneLine(page: Page, line: string) {
  await onScreen(page, line)
  const card = page.getByTestId("your-share")
  await expect(card).toHaveText(line)
}

test.describe("story 73: what a guest owes", () => {
  test("a guest who said i'm in sees nothing has been split with them yet", async ({ page }) => {
    await seed({ expenses: UNSPLIT, you: null, answer: "going" })
    await open(page)
    await oneLine(page, "nothing has been split with you yet")
  })

  test("the line stays whole on screen with all text at twice its size", async ({ page }) => {
    await seed({
      expenses: OWNER_AND_JO.map((e) => ({ ...e, splits: e.splits.map((s) => (s.user_id === JO_ID ? { ...s, user_id: USER_ID } : s)) })),
      you: USER_ID,
      answer: "going",
    })
    await page.context().clearCookies()
    await open(page)
    await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
      const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
      document.documentElement.style.fontSize = "200%"
      all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
    })
    const card = page.getByTestId("your-share")
    await card.scrollIntoViewIfNeeded()
    const box = (await card.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })

  test("a visitor who has not answered gets no money in the page at all", async ({ page }) => {
    await seed({ expenses: UNSPLIT, you: null, answer: null, role: "visitor" })
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByRole("heading", { name: "Lake weekend" }).first()).toBeVisible()
    await expect(page.getByRole("list", { name: "expenses" })).toHaveCount(0)
    expect(await page.locator("body").innerText()).not.toMatch(/\$\s?\d|your share|owe/)
    // Not hidden: absent from the page source too.
    expect(await page.content()).not.toMatch(/1,800|2,270|\$1800|"amount"|your share/)
  })
})

test.describe("signed out, a guest with no account", () => {
  test("who said i'm in is never told settled up over $2,270 nobody split", async ({ page }) => {
    await seed({ expenses: UNSPLIT, you: null, answer: "going" })
    await open(page)
    await onScreen(page, "nothing has been split with you yet")
    const text = await allOfIt(page)
    expect(text).not.toMatch(SAYS_SETTLED)
    expect(text).toContain("nothing has been split yet, so there is nothing to settle.")
  })

  test("who said i'm in is told none of it is split with them", async ({ page }) => {
    await seed({ expenses: OWNER_AND_JO, you: null, answer: "going" })
    await open(page)
    await onScreen(page, "nothing has been split with you yet")
    expect(await allOfIt(page)).not.toMatch(SAYS_SETTLED)
  })

  test("who said maybe sees the expenses and no balance line at all", async ({ page }) => {
    await seed({ expenses: OWNER_AND_JO, payments: PAID_BACK, you: null, answer: "maybe" })
    await open(page)
    await expect(page.getByText("your balance")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "balances", exact: true })).toHaveCount(0)
    const text = await allOfIt(page)
    expect(text).not.toContain("settled")
    expect(text).not.toContain("owe")
  })
})

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("in, with nothing split: no settled up", async ({ page }) => {
    await seed({ expenses: UNSPLIT, you: USER_ID, answer: "going" })
    await open(page)
    await onScreen(page, "nothing has been split with you yet")
    expect(await allOfIt(page)).not.toMatch(SAYS_SETTLED)
  })

  test("in, but not in any split: says so, even after the others square up", async ({ page }) => {
    await seed({ expenses: OWNER_AND_JO, payments: PAID_BACK, you: USER_ID, answer: "going" })
    await open(page)
    await onScreen(page, "nothing has been split with you yet")
    await page.getByRole("button", { name: "balances", exact: true }).click()
    await expect(page.getByText("everyone’s settled up.")).toBeVisible()
    const mine = page.getByRole("list", { name: "everyone going" }).getByRole("listitem").filter({ hasText: "(you)" })
    await expect(mine).toContainText("not in a split")
    await expect(mine).not.toContainText("settled")
  })

  test("a maybe sees no balance line at all", async ({ page }) => {
    await seed({ expenses: UNSPLIT, you: USER_ID, answer: "maybe" })
    await open(page)
    await expect(page.getByText("your balance")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "balances", exact: true })).toHaveCount(0)
    expect(await allOfIt(page)).not.toContain("settled")
  })

  test("in a split and paid back: settled up", async ({ page, context, baseURL }) => {
    await context.clearCookies()
    await signIn(context, baseURL!)
    await seed({ expenses: OWNER_AND_JO.map((e) => ({ ...e, splits: e.splits.map((s) => (s.user_id === JO_ID ? { ...s, user_id: USER_ID } : s)) })), payments: [{ ...PAID_BACK[0], from: USER_ID }], you: USER_ID, answer: "going" })
    await open(page)
    await onScreen(page, "your share so far: $1,135.00")
    await page.getByRole("button", { name: "balances", exact: true }).click()
    await expect(page.getByText("everyone’s settled up.")).toBeVisible()
  })

  test("in a split and not paid back: says what is owed", async ({ page }) => {
    await seed({ expenses: OWNER_AND_JO.map((e) => ({ ...e, splits: e.splits.map((s) => (s.user_id === JO_ID ? { ...s, user_id: USER_ID } : s)) })), you: USER_ID, answer: "going" })
    await open(page)
    await oneLine(page, "your share so far: $1,135.00")
    const text = await allOfIt(page)
    expect(text).not.toMatch(SAYS_SETTLED)
    expect(text).toContain("you owe maya")
  })
})
