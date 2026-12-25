import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 42: the invite email never asks for a sign-up.
 *
 * The owner adds two people by email, one with an account and one without.
 * Both get the same email. Its "maybe" button opens the plan's shared link
 * with "maybe" picked; a friend who is not signed in is asked only for a
 * first name, never sent to /auth, and no link carries their address.
 */

const TRIP_ID = "42424242-4242-4424-8424-424242424242"
const SLUG = "0a1b2c3d4e5f60718293a4b5c6d7e8f9"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const MEMBER_ID = "43434343-4343-4434-8434-434343434343"

async function seed() {
  await resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" },
        { id: MEMBER_ID, name: "Pal", username: "pal", email: "pal@example.com" },
      ],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "Tess's 30th", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: USER_ID, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago" },
      ],
      activities: [
        { id: "a0000000-0000-4000-8000-000000000001", itinerary_id: TRIP_ID, user_id: USER_ID, title: "tacos", start_time: "2027-03-06T00:00:00+00:00", order_index: 0, day: null, location: null, description: null },
        { id: "a0000000-0000-4000-8000-000000000002", itinerary_id: TRIP_ID, user_id: USER_ID, title: "karaoke", start_time: "2027-03-06T02:00:00+00:00", order_index: 1, day: null, location: null, description: null },
        { id: "a0000000-0000-4000-8000-000000000003", itinerary_id: TRIP_ID, user_id: USER_ID, title: "rooftop", start_time: "2027-03-06T04:00:00+00:00", order_index: 2, day: null, location: null, description: null },
        { id: "a0000000-0000-4000-8000-000000000004", itinerary_id: TRIP_ID, user_id: USER_ID, title: "late breakfast", start_time: "2027-03-06T16:00:00+00:00", order_index: 3, day: null, location: null, description: null },
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }] },
  )
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"))

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

test("one invite email for everyone, and its answer buttons ask only for a first name", async ({ browser, baseURL }) => {
  await seed()

  // The owner adds a friend without an account and one with.
  const owner = await browser.newContext()
  await signIn(owner, baseURL!)
  const res = await owner.request.post("/api/invitations/send", {
    data: { itineraryId: TRIP_ID, emails: ["new.friend@example.com", "pal@example.com"], itineraryTitle: "Tess's 30th", senderName: "tester@example.com" },
  })
  expect(res.ok()).toBe(true)
  await owner.close()

  // The member's email is sent without waiting; give it a moment to arrive.
  await expect.poll(async () => (await mock()).emails.length).toBeGreaterThanOrEqual(2)
  const { emails } = await mock()
  const to = (address: string) => emails.find((m: any) => [m.to].flat().includes(address)) as any
  const guestMail = to("new.friend@example.com")
  const memberMail = to("pal@example.com")

  for (const mail of [guestMail, memberMail]) {
    expect(mail.subject).toBe("Tess invited you to Tess's 30th")
    expect(mail.html.toLowerCase()).not.toMatch(/sign up for|join &amp; rsvp|create an account/)
    expect(mail.text).toContain("tacos")
    expect(mail.text).toContain("rooftop")
    expect(mail.text).not.toContain("late breakfast")
    for (const link of hrefs(mail.html).filter((h) => h.includes(SLUG))) {
      expect(link).not.toMatch(/@|%40|email=|phone=/)
      expect(new URL(link).pathname).toBe(`/p/${SLUG}`)
      // Story 89: the share link itself marks the person as invited; no ?share=1.
      expect(new URL(link).searchParams.get("share")).toBeNull()
    }
  }
  // The very same template: only the recipient differs.
  expect(guestMail.html).toBe(memberMail.html)

  // A friend, not signed in, taps "maybe".
  const maybe = hrefs(guestMail.html).find((h) => h.includes("rsvp=tentative"))!
  const friend = await browser.newContext({ viewport: test.info().project.use.viewport ?? undefined })
  const page = await friend.newPage()
  await page.goto(maybe.replace(/^https?:\/\/[^/]+/, baseURL!))
  await expect(page.getByLabel("your first name").filter({ visible: true })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe(`/p/${SLUG}`)
  await expect(page.getByRole("button", { name: "maybe", exact: true }).filter({ visible: true })).toHaveAttribute("aria-pressed", "true")

  await page.getByLabel("your first name").filter({ visible: true }).fill("Priya")
  await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
  await expect(page.getByText("you’re a maybe, Priya").filter({ visible: true })).toBeVisible()
  const saved = (await mock()).tables.guest_rsvps?.filter((r: any) => r.itinerary_id === TRIP_ID) ?? []
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({ first_name: "Priya", response: "maybe" })

  // At the largest text the page still answers, still not via sign-in.
  await page.goto(maybe.replace(/^https?:\/\/[^/]+/, baseURL!))
  await largestText(page)
  expect(new URL(page.url()).pathname).toBe(`/p/${SLUG}`)
  await expect(page.getByText("you’re a maybe, Priya").filter({ visible: true })).toBeVisible()
  await friend.close()
})
