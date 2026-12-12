import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 83: a stranger from discover can steal, not answer.
 *
 * "are you in?" shows only to someone who came by the plan's own shared link
 * (?share, which the owner's copy link and the send screen put on it), or who
 * is signed in and was added by the owner. Anyone who finds a public plan
 * another way (discover, a profile, a search engine) gets "steal this" and
 * "save". The owner can turn answers off for a plan entirely.
 */

const TRIP_ID = "83838383-8383-4838-8838-838383838383"
const SLUG = "birthday-dinner-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
/** Story 89: the plan's share link (the stand-in makes it from the id). */
const SLUG_SHARE = TRIP_ID.replace(/-/g, "")
const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"

const card = {
  id: TRIP_ID,
  slug: SLUG,
  title: "birthday dinner",
  kind: "event",
  start_date: "2027-03-05",
  end_date: "2027-03-05",
  date_tbd: false,
  location: "Austin, TX",
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "deshawn",
  author_username: "deshawn",
  author_avatar_url: null,
  steals: 0,
  saves: 0,
  saved: false,
  stop_count: 3,
  first_stops: ["drinks", "dinner", "cake"],
}

function seed(ownerId = OWNER, extra: { answersOff?: boolean; invitedUser?: string } = {}) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OWNER, name: "DeShawn", username: "deshawn" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: "birthday dinner", kind: "event", location: "Austin, TX",
          start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: ownerId, is_public: true,
          show_on_discover: true, share_precise_location: true, timezone: "America/Chicago",
          invitations_enabled: !extra.answersOff,
        },
      ],
      activities: ["drinks", "dinner", "cake"].map((title, i) => ({
        id: `efefefef-efef-4fef-8fef-efefefefef0${i}`, itinerary_id: TRIP_ID, user_id: ownerId, title,
        start_time: `2027-03-06T0${i + 1}:30:00+00:00`, order_index: i, day: null, location: null, description: null,
      })),
      itinerary_invitations: extra.invitedUser
        ? [{ id: "abababab-abab-4bab-8bab-abababababab", itinerary_id: TRIP_ID, invitee_id: extra.invitedUser, status: "pending", joined_via: "owner" }]
        : [],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "DeShawn", avatar_url: null, profile_open: true }],
      discover_cards: [card],
    },
  )
}

const askBar = (page: Page) => page.getByText("are you in?").filter({ visible: true })
const answerButtons = (page: Page) => page.getByRole("button", { name: "i’m in", exact: true }).filter({ visible: true })
const stealButton = (page: Page) => page.getByRole("link", { name: "steal this event" }).filter({ visible: true })
const saveButton = (page: Page) => page.getByRole("button", { name: "save", exact: true }).filter({ visible: true })

async function expectStealNotAnswer(page: Page) {
  await expect(page.getByRole("heading", { name: "birthday dinner" })).toBeVisible()
  await page.waitForLoadState("networkidle")
  await expect(stealButton(page).first()).toBeVisible()
  await expect(askBar(page)).toHaveCount(0)
  await expect(answerButtons(page)).toHaveCount(0)
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? "signed in" : "signed out", () => {
    test.beforeEach(async ({ context, baseURL }) => {
      if (signedIn) await signIn(context, baseURL!)
    })

    test("opened from discover: steal and save, no answer bar", async ({ page }) => {
      await seed()
      await page.goto("/discover")
      await page.getByRole("link", { name: "open" }).first().click()
      await page.waitForURL(`**/p/${SLUG}`)
      await expectStealNotAnswer(page)
      await expect(saveButton(page).first()).toBeVisible()
    })

    test("opened from a search engine (the plain address): steal, no answer bar", async ({ page }) => {
      await seed()
      await page.goto(`/p/${SLUG}`, { referer: "https://www.google.com/" })
      await expectStealNotAnswer(page)
    })

    test("opened from the shared link: asked “are you in?”, and still asked on the plain address later", async ({ page }) => {
      await seed()
      await page.goto(`/p/${SHARE_LINK}`)
      await expect(askBar(page).first()).toBeVisible()
      await expect(answerButtons(page).first()).toBeVisible()
      await page.goto(`/p/${SLUG}`)
      await expect(answerButtons(page).first()).toBeVisible()
    })

    test("answers off: even the shared link gets steal, not answer", async ({ page }) => {
      await seed(OWNER, { answersOff: true })
      await page.goto(`/p/${SHARE_LINK}`)
      await expectStealNotAnswer(page)
    })

    test("at the largest text, a visitor from discover still gets steal, not answer", async ({ page }) => {
      await seed()
      await page.goto(`/p/${SLUG}`)
      await largestText(page)
      await expectStealNotAnswer(page)
    })
  })
}

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => signIn(context, baseURL!))

  test("someone the owner added is asked, however they got there", async ({ page }) => {
    await seed(OWNER, { invitedUser: USER_ID })
    await page.goto(`/p/${SLUG}`)
    await expect(answerButtons(page).first()).toBeVisible()
  })

  test("the owner's add people hands out the shared link", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! })
    await seed(USER_ID)
    await page.goto(`/p/${SLUG}`)
    await page.getByRole("button", { name: "add people", exact: true }).filter({ visible: true }).first().click()
    await page.getByRole("dialog", { name: "add people" }).getByRole("button", { name: "copy link" }).click()
    await expect(page.getByRole("dialog", { name: "add people" }).getByText("copied", { exact: true })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/p/${SLUG_SHARE}$`))
  })

  test("the owner can turn answers off, and back on", async ({ page }) => {
    await seed(USER_ID)
    await page.goto(`/p/${SLUG}`)
    const toggle = page.getByRole("switch", { name: "take answers" }).filter({ visible: true }).first()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await expect.poll(async () => (await mock()).tables.itineraries[0].invitations_enabled).toBe(false)
    await toggle.click()
    await expect.poll(async () => (await mock()).tables.itineraries[0].invitations_enabled).toBe(true)
  })
})
