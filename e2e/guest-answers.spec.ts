import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 56: guest answers can't be padded.
 *
 * One device has one answer. Two devices using the same name are both kept
 * and the person who made the plan sees them marked as possible duplicates,
 * and can remove any answer. Names are tidied and capped at 40 characters.
 */

const TRIP_ID = "56565656-5656-4565-8565-565656565656"
const SLUG = "game-night-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const OTHER_OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"

function seed(ownerId: string, guests: { name: string; response?: string }[] = [], rpc: Record<string, unknown> = {}) {
  return resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Maya", username: "maya" }],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "game night", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: ownerId, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago" },
      ],
      activities: [{ id: "efefefef-efef-4fef-8fef-efefefefefef", itinerary_id: TRIP_ID, user_id: ownerId, title: "catan", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: null, description: null }],
      guest_rsvps: guests.map((g, i) => ({
        id: `00000000-0000-4000-8000-00000000010${i}`,
        itinerary_id: TRIP_ID,
        guest_token: `00000000-0000-4000-8000-00000000000${i}`,
        first_name: g.name,
        response: g.response ?? "going",
      })),
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "Maya", avatar_url: null, profile_open: true }], ...rpc },
  )
}

const answersOnTrip = async () => (await mock()).tables.guest_rsvps?.filter((r: any) => r.itinerary_id === TRIP_ID) ?? []

async function answer(page: Page, choice: string, name?: string) {
  await page.getByRole("button", { name: choice, exact: true }).filter({ visible: true }).click()
  if (name !== undefined) {
    await page.getByLabel("your first name").filter({ visible: true }).fill(name)
    await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
  }
}

test.describe("signed out, a guest", () => {
  test("answering twice from one device leaves one answer, with the name tidied", async ({ page }) => {
    await seed(OTHER_OWNER)
    await page.goto(`/p/${SHARE_LINK}`)
    await answer(page, "i’m in", "  test    priya  ")
    await expect(page.getByText("you’re in, test priya").filter({ visible: true })).toBeVisible()
    expect((await answersOnTrip()).map((r: any) => r.first_name)).toEqual(["test priya"])

    // Change the answer, then come back later and answer again.
    await page.getByRole("button", { name: "change" }).filter({ visible: true }).click()
    await answer(page, "maybe", "test priya")
    await expect(page.getByText("you’re a maybe, test priya").filter({ visible: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText("you’re a maybe, test priya").filter({ visible: true })).toBeVisible()
    await page.getByRole("button", { name: "change" }).filter({ visible: true }).click()
    await answer(page, "i’m in", "test priya")
    await expect(page.getByText("you’re in, test priya").filter({ visible: true })).toBeVisible()

    const saved = await answersOnTrip()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ first_name: "test priya", response: "going" })
  })

  test("the name box stops at 40 characters", async ({ page }) => {
    await seed(OTHER_OWNER)
    await page.goto(`/p/${SHARE_LINK}`)
    await page.getByRole("button", { name: "i’m in", exact: true }).filter({ visible: true }).click()
    const box = page.getByLabel("your first name").filter({ visible: true })
    await box.pressSequentially("x".repeat(45))
    expect(await box.inputValue()).toHaveLength(40)
  })

  test("is told to wait when too many answers came from here, and nothing is saved", async ({ page }) => {
    await seed(OTHER_OWNER, [], { guest_rsvp_respond: { __error: { code: "TR429", message: "Too many answers from here." } } })
    await page.goto(`/p/${SHARE_LINK}`)
    await answer(page, "i’m in", "Priya")
    const alert = page.getByRole("alert").filter({ hasText: "that’s a lot of answers from here. wait a few minutes and try again." }).filter({ visible: true })
    await expect(alert).toBeVisible()
    const box = await alert.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(await answersOnTrip()).toHaveLength(0)
  })

  test("never sees the organiser's list", async ({ page }) => {
    await seed(OTHER_OWNER, [{ name: "test priya" }, { name: "test priya" }])
    await page.goto(`/p/${SHARE_LINK}`)
    await expect(page.getByRole("heading", { name: "who’s in" }).filter({ visible: true })).toBeVisible()
    await expect(page.getByRole("list", { name: "answers", exact: true })).toHaveCount(0)
    await expect(page.getByText("possible duplicate")).toHaveCount(0)
  })
})

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("the person who made it sees two devices with one name marked, and can remove any answer", async ({ page }) => {
    await seed(USER_ID, [{ name: "test priya" }, { name: "Test  Priya" }, { name: "Dev", response: "maybe" }])
    await page.goto(`/p/${SHARE_LINK}`)
    const list = page.getByRole("list", { name: "answers", exact: true })
    await expect(list).toBeVisible()
    const rows = list.getByRole("listitem")
    await expect(rows).toHaveCount(3)
    // Both kept, both marked; the third is not.
    await expect(rows.filter({ hasText: "possible duplicate" })).toHaveCount(2)
    await expect(rows.filter({ hasText: "Dev" })).not.toContainText("possible duplicate")
    await expect(page.getByText(/^2 answers use the same name from different devices\./)).toBeVisible()

    // The mark and the remove control are on the screen, not off its edge.
    const width = page.viewportSize()!.width
    for (const el of [rows.first().getByText("possible duplicate"), rows.first().getByRole("button", { name: /^remove/ })]) {
      await el.scrollIntoViewIfNeeded()
      const box = await el.boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    }
    const remove = await rows.first().getByRole("button", { name: /^remove/ }).boundingBox()
    expect(remove!.height).toBeGreaterThanOrEqual(44)

    // Remove one of the two: asked first, then gone, and the mark with it.
    await rows.nth(1).getByRole("button", { name: /^remove/ }).click()
    await rows.nth(1).getByRole("button", { name: /^yes, remove/ }).click()
    await expect(rows).toHaveCount(2)
    await expect(page.getByText("possible duplicate")).toHaveCount(0)
    const { tables } = await mock()
    expect(tables.guest_rsvps.map((r: any) => r.first_name)).toEqual(["test priya", "Dev"])
    // Moved aside, not destroyed.
    expect(tables.guest_rsvps_removed.map((r: any) => r.first_name)).toEqual(["Test  Priya"])

    // Any answer can go, not only a marked one.
    await rows.filter({ hasText: "Dev" }).getByRole("button", { name: /^remove/ }).click()
    await rows.filter({ hasText: "Dev" }).getByRole("button", { name: /^yes, remove/ }).click()
    await expect(rows).toHaveCount(1)
  })

  test("someone else signed in does not get the list", async ({ page }) => {
    await seed(OTHER_OWNER, [{ name: "test priya" }, { name: "test priya" }])
    await page.goto(`/p/${SHARE_LINK}`)
    await expect(page.getByRole("heading", { name: "who’s in" }).filter({ visible: true })).toBeVisible()
    await expect(page.getByRole("list", { name: "answers", exact: true })).toHaveCount(0)
  })
})
