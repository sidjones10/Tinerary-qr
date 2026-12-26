import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 118, part 3: expenses, comments, the packing list and photos for a
 * plan with co-hosts and guests. Who may do what is decided by the database
 * (__tests__/db/extras-for-the-group-db.test.ts); this is what each sees.
 */
const TRIP_ID = "11811811-8118-4118-8118-118118118118"
const OWNER_ID = "66666666-6666-4666-8666-666666666666"
const PRIYA = "99999999-9999-4999-8999-999999999999"
const SHARE_LINK = TRIP_ID.replace(/-/g, "")

const pic = (colour: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${colour}"/></svg>`)}`
type Who = "owner" | "cohost" | "guest" | "name only" | "link only"

function extrasFor(who: Who) {
  const owner = who === "owner"
  const host = owner || who === "cohost"
  const you = who === "name only" ? null : USER_ID
  const post = who !== "name only" && who !== "link only"
  const mine = who === "owner" ? "Maya" : "Tess"
  const split = [{ user_id: OWNER_ID, amount: 20, paid: false }, { user_id: USER_ID, amount: 20, paid: false }]
  return {
    role: owner ? "owner" : "group", you, on_discover: false, currency: "USD", can_post: post, can_write_packing: host,
    on: { photos: true, packing: true, expenses: true, comments: true },
    photos: [
      { id: "p1", url: pic("#f43f5e"), caption: "the dock", by: "Maya", day: null, can_remove: owner, can_edit: owner },
      { id: "p2", url: pic("#0ea5e9"), caption: null, by: "Tess", day: null, can_remove: post, can_edit: post },
    ],
    packing: [
      { id: "k1", name: "sunscreen", quantity: 1, ticked: false, can_remove: host },
      { id: "k2", name: "a jacket", quantity: 1, ticked: false, can_remove: host },
    ],
    comments: [
      { id: "c1", name: "Maya", text: "who is driving?", at: "2026-12-20T00:00:00Z", edited: false, can_edit: owner, can_remove: owner },
      { id: "c2", name: mine === "Maya" ? "Tess" : mine, text: "I can take four", at: "2026-12-20T01:00:00Z", edited: true, can_edit: post && !owner, can_remove: post },
    ],
    can_add_expense: post,
    expenses: [
      { id: "e1", title: "Boat", amount: 60, currency: "USD", date: "2027-02-06", category: "activities", paid_by: PRIYA, added_by: "Tess", can_edit: host || who === "guest",
        splits: [...split, { user_id: PRIYA, amount: 20, paid: true }] },
      { id: "e2", title: "Groceries", amount: 40, currency: "USD", date: "2027-02-05", category: "food", paid_by: owner ? USER_ID : OWNER_ID, added_by: null, can_edit: host,
        splits: [{ user_id: OWNER_ID, amount: 20, paid: true }, { user_id: USER_ID, amount: 20, paid: false }] },
    ],
    payments: [],
    people: [
      { id: OWNER_ID, name: "Maya", going: true, guest: false },
      { id: USER_ID, name: "Tess", going: true, guest: false },
      { id: PRIYA, name: "priya", going: false, guest: true },
    ],
    ...(post ? { payers: [{ id: OWNER_ID, name: "Maya", guest: false }, { id: USER_ID, name: "Tess", guest: false }, { id: PRIYA, name: "priya", guest: true }] } : {}),
  }
}

function seed(who: Who) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: OWNER_ID, name: "Maya", username: "maya" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: "test-lake-weekend", title: "TEST lake weekend", kind: "trip", location: "Canyon Lake, TX",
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
      trip_whos_in: [{ first_name: "Tess", response: "going", is_you: who !== "link only" }],
      trip_extras: extrasFor(who),
      trip_expense_save: "e9",
      trip_expense_pay: "y9",
      trip_comment_edit: true,
      trip_packing_tick: true,
    },
  )
}

const extras = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "extras" }) })
async function open(page: Page, section: "photos" | "packing list" | "expenses" | "comments") {
  await page.goto(`/p/${SHARE_LINK}`)
  await extras(page).getByRole("button", { name: section, exact: true }).click()
}
const sent = async (name: string) => (await mock()).log.filter((l) => l.table === name).map((l) => l.body)

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}
async function allTextTwiceAsBig(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

test.describe("a signed-in guest", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
    await seed("guest")
  })

  test("adds an expense a first-name guest paid for, with their own share", async ({ page }) => {
    await open(page, "expenses")
    const list = page.getByRole("list", { name: "expenses" })
    await expect(list.getByRole("listitem").filter({ hasText: "Boat" })).toContainText(/paid by priya · feb 6.*split 3 ways · added by Tess/)
    await expect(list.getByRole("listitem").filter({ hasText: "Groceries" })).not.toContainText("added by")
    // Theirs to change, not the owner's.
    await expect(page.getByRole("button", { name: "edit Boat" })).toBeVisible()
    await expect(page.getByRole("button", { name: "edit Groceries" })).toHaveCount(0)

    await page.getByRole("button", { name: "add expense" }).click()
    const form = page.getByRole("dialog", { name: "add expense" })
    await expect(form.getByLabel("paid by")).toHaveValue(USER_ID)
    await expect(form.getByRole("checkbox")).toHaveCount(2)
    await form.getByLabel("description").fill("Tacos")
    await form.getByLabel(/amount/).fill("30")
    await form.getByLabel("paid by").selectOption({ label: "priya" })
    await expect(form.getByRole("checkbox", { name: /priya/ })).toBeChecked()
    await expect(form.getByText("3 people · $10.00 each")).toBeVisible()
    await fits(page)
    await form.getByRole("button", { name: "add expense" }).click()
    await expect(form).toHaveCount(0)
    const [body] = await sent("trip_expense_save")
    expect(body.p_paid_by).toBe(PRIYA)
    expect(body.p_splits).toHaveLength(3)
    expect(body.p_splits).toContainEqual({ user_id: PRIYA, amount: 10 })
  })

  test("changing the payer back takes the first-name guest out of the split", async ({ page }) => {
    await open(page, "expenses")
    await page.getByRole("button", { name: "edit Boat" }).click()
    const form = page.getByRole("dialog", { name: "edit expense" })
    await expect(form.getByRole("checkbox")).toHaveCount(3)
    await form.getByLabel("paid by").selectOption(OWNER_ID)
    await expect(form.getByRole("checkbox")).toHaveCount(2)
    await form.getByRole("button", { name: "save changes" }).click()
    await expect(form).toHaveCount(0)
    expect((await sent("trip_expense_save"))[0].p_splits.map((s: { user_id: string }) => s.user_id).sort()).toEqual([OWNER_ID, USER_ID].sort())
  })

  test("marks what they owe as paid, and nobody else's", async ({ page }) => {
    await open(page, "expenses")
    await page.getByRole("button", { name: "balances", exact: true }).click()
    const settle = page.getByRole("list", { name: "to settle up" })
    await expect(settle.getByRole("button", { name: "mark as paid" })).toHaveCount(1)
    await settle.getByRole("button", { name: "mark as paid" }).click()
    await expect.poll(async () => (await sent("trip_expense_pay")).length).toBe(1)
    expect((await sent("trip_expense_pay"))[0]).toMatchObject({ p_from: USER_ID, p_to: PRIYA })
    await expect(page.getByText("only the person who owes can mark it")).toBeVisible()
  })

  test("edits their own comment in place", async ({ page }) => {
    await open(page, "comments")
    const list = page.getByRole("list", { name: "comments" })
    await expect(list.getByRole("listitem").filter({ hasText: "I can take four" })).toContainText("edited")
    await expect(list.getByRole("button", { name: /^edit/ })).toHaveCount(1)
    await expect(list.getByRole("button", { name: /^remove/ })).toHaveCount(1)
    await list.getByRole("button", { name: /^edit/ }).click()
    const field = list.getByRole("textbox", { name: "edit your comment" })
    await expect(field).toHaveValue("I can take four")
    await field.fill("I can take Five")
    await fits(page)
    await list.getByRole("button", { name: "save" }).click()
    await expect(field).toHaveCount(0)
    expect(await sent("trip_comment_edit")).toEqual([{ p_id: "c2", p_text: "I can take Five" }])
  })

  test("a comment edit that doesn't save keeps the words", async ({ page }) => {
    await mock({ rpc: { trip_comment_edit: { __error: { message: "no" } } } })
    await open(page, "comments")
    const list = page.getByRole("list", { name: "comments" })
    await list.getByRole("button", { name: /^edit/ }).click()
    await list.getByRole("textbox", { name: "edit your comment" }).fill("five")
    await list.getByRole("button", { name: "save" }).click()
    await expect(list.getByRole("alert")).toHaveText("that didn’t save. try again.")
    await expect(list.getByRole("textbox", { name: "edit your comment" })).toHaveValue("five")
  })

  test("ticks the packing list and can't write it", async ({ page }) => {
    await open(page, "packing list")
    await page.getByRole("checkbox", { name: "sunscreen" }).check()
    await expect(page.getByText("1 of 2 packed")).toBeVisible()
    await expect(page.getByLabel("add an item")).toHaveCount(0)
    await expect(extras(page).getByRole("button", { name: /^remove/ })).toHaveCount(0)
  })

  test("sees who added each photo, and removes only their own", async ({ page }) => {
    await open(page, "photos")
    await expect(extras(page).getByText("added by Maya")).toBeVisible()
    await expect(extras(page).getByText("added by Tess")).toBeVisible()
    await expect(page.getByRole("button", { name: "add photos" })).toBeVisible()
    await expect(extras(page).getByRole("button", { name: /^remove/ })).toHaveCount(1)
    await page.getByRole("button", { name: "open photo: the dock" }).click()
    await expect(page.getByRole("dialog", { name: /photo/ }).getByText("added by Maya")).toBeVisible()
  })
})

test("a co-host writes the packing list and changes any expense, but not anyone's comment", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed("cohost")
  await open(page, "packing list")
  await expect(page.getByLabel("add an item")).toBeVisible()
  await expect(extras(page).getByRole("button", { name: /^remove/ })).toHaveCount(2)
  await extras(page).getByRole("button", { name: "expenses", exact: true }).click()
  await expect(page.getByRole("button", { name: /^edit (Boat|Groceries)$/ })).toHaveCount(2)
  await extras(page).getByRole("button", { name: "comments", exact: true }).click()
  await expect(page.getByRole("list", { name: "comments" }).getByRole("button", { name: /^remove/ })).toHaveCount(1)
})

test("a guest with only a first name reads everything and adds nothing", async ({ page }) => {
  await seed("name only")
  await open(page, "expenses")
  await expect(page.getByRole("button", { name: "add expense" })).toHaveCount(0)
  await expect(page.getByText("anyone here with an account can add it and say you paid")).toBeVisible()
  await extras(page).getByRole("button", { name: "comments", exact: true }).click()
  await expect(page.getByText("who is driving?")).toBeVisible()
  await expect(page.getByLabel("add a comment")).toHaveCount(0)
  await extras(page).getByRole("button", { name: "photos", exact: true }).click()
  await expect(page.getByRole("button", { name: "add photos" })).toHaveCount(0)
  await extras(page).getByRole("button", { name: "packing list", exact: true }).click()
  await expect(page.getByRole("checkbox")).toHaveCount(0)
})

test("signed in with the link but no answer yet: told to answer first", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed("link only")
  for (const [section, words] of [["photos", "add photos"], ["packing list", "tick things off"], ["comments", "comment"]] as const) {
    await open(page, section)
    await expect(page.getByText(`say you’re in, or a maybe, to ${words}.`)).toBeVisible()
  }
})

test("everything fits with the largest text", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await seed("cohost")
  for (const section of ["photos", "packing list", "expenses", "comments"] as const) {
    await open(page, section)
    await expect(extras(page).getByRole("heading", { name: section, level: 3 })).toBeVisible()
    if (section === "comments") await page.getByRole("button", { name: /^edit your/ }).click()
    await allTextTwiceAsBig(page)
    await fits(page)
  }
})
