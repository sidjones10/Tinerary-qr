import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 57: the details travel with the plan.
 *
 * Names are never lowercased: a title, a stop name, a place and a person's
 * name read exactly as typed on the trip page and on the print cards. The
 * print cards carry each stop's address and note, and nothing on them is
 * smaller than 7pt.
 */

const TRIP_ID = "55555555-5555-4555-8555-555555555555"
const OWNER_ID = "66666666-6666-4666-8666-666666666666"
const SLUG = "mayas-birthday-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")

const TITLE = "Maya's Birthday at The Rustic"
const PLACE = "San Antonio, TX"
const HOST = "DeShawn McAllister"
const STOPS = [
  { title: "Dinner at Loro", location: "2115 S Lamar Blvd, Austin, TX", description: "Bring cash. Ask for Priya O'Neil", start_time: "2027-02-08T01:30:00+00:00" },
  { title: "Drinks at The Esquire Tavern", location: "155 E Commerce St", description: null, start_time: "2027-02-08T03:00:00+00:00" },
]
/** Words only a person could have typed: each has a capital the old pages flattened. */
const TYPED = [TITLE, "San Antonio", "Dinner at Loro", "Drinks at The Esquire Tavern", "2115 S Lamar Blvd", "Bring cash.", "Priya O'Neil", "DeShawn"]

function seed(ownerId: string) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "tester", username: "tester" },
        { id: OWNER_ID, name: HOST, username: "DeShawnMc" },
      ],
      itineraries: [
        {
          id: TRIP_ID,
          slug: SLUG,
          title: TITLE,
          kind: "event",
          location: PLACE,
          start_date: "2027-02-07",
          end_date: "2027-02-07",
          date_tbd: false,
          user_id: ownerId,
          is_public: true,
          show_on_discover: false,
          share_precise_location: true,
          timezone: "America/Chicago",
        },
      ],
      activities: STOPS.map((s, i) => ({
        id: `77777777-7777-4777-8777-77777777777${i}`,
        itinerary_id: TRIP_ID,
        user_id: ownerId,
        order_index: i,
        day: null,
        ...s,
      })),
      // Since story 90 notes live apart, handed out by trip_notes().
      stop_notes: STOPS.flatMap((s, i) =>
        s.description ? [{ activity_id: `77777777-7777-4777-8777-77777777777${i}`, itinerary_id: TRIP_ID, note: s.description }] : [],
      ),
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: HOST, avatar_url: null, profile_open: true }] },
  )
}

/**
 * Every piece of visible text that holds typed words, with how the page
 * shows it: the text itself and any style that would change its case.
 */
async function shownTyped(page: Page, typed: string[]) {
  return page.evaluate((words) => {
    const found: { word: string; text: string; transform: string; fontPx: number }[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      const text = node.textContent ?? ""
      if (!el || !text.trim() || el.closest("script, style, noscript")) continue
      if (!el.getClientRects().length) continue
      const style = getComputedStyle(el)
      for (const word of words) {
        if (text.toLowerCase().includes(word.toLowerCase())) {
          found.push({ word, text: text.trim(), transform: style.textTransform, fontPx: parseFloat(style.fontSize) })
        }
      }
    }
    return found
  }, typed)
}

for (const who of ["signed out", "signed in as a guest", "signed in as the organiser"] as const) {
  test.describe(who, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await seed(who === "signed in as the organiser" ? USER_ID : OWNER_ID)
      if (who !== "signed out") await signIn(context, baseURL!)
      // Story 91: friends printing the cards opened the plan's share link first.
      if (who !== "signed in as the organiser") {
        await context.addInitScript(([id, code]) => localStorage.setItem(`tinerary_share_pass:${id}`, code), [TRIP_ID, SHARE_LINK])
      }
    })

    test("the trip page shows the title, place, stops and host as typed", async ({ page }) => {
      await page.goto(`/p/${SHARE_LINK}`)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      const shown = await shownTyped(page, TYPED)
      // Each typed thing is on the page, spelled as typed and not restyled.
      for (const word of [TITLE, "San Antonio", "Dinner at Loro", "Drinks at The Esquire Tavern", "DeShawn"]) {
        expect(shown.filter((s) => s.word === word).length, `"${word}" is on the page`).toBeGreaterThan(0)
      }
      for (const s of shown) {
        expect(s.text, `"${s.word}" is spelled as typed`).toContain(s.word)
        expect(s.transform, `"${s.text}" is not restyled`).toBe("none")
      }
    })

    test("the print cards show names as typed, with each stop's address and note", async ({ page }) => {
      await page.goto(`/itinerary/${TRIP_ID}/print`)
      await expect(page.locator("[data-stop-name]").first()).toBeVisible()
      const shown = await shownTyped(page, TYPED)
      for (const word of [TITLE, "San Antonio", "Dinner at Loro", "2115 S Lamar Blvd", "Bring cash.", "Priya O'Neil", "Drinks at The Esquire Tavern"]) {
        expect(shown.filter((s) => s.word === word).length, `"${word}" is on the cards`).toBeGreaterThan(0)
      }
      for (const s of shown) {
        expect(s.text, `"${s.word}" is spelled as typed`).toContain(s.word)
        expect(s.transform, `"${s.text}" is not restyled`).toBe("none")
      }
      // The address and note sit under their own stop, and no text on a card is under 7pt.
      const first = page.locator("[data-stop]").first()
      await expect(first.locator("[data-stop-address]")).toHaveText("2115 S Lamar Blvd, Austin, TX")
      await expect(first.locator("[data-stop-note]")).toHaveText("Bring cash. Ask for Priya O'Neil")
      const smallest = await page.evaluate(() => {
        let min = Infinity
        for (const card of document.querySelectorAll("[data-pocket-card]")) {
          const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim() || !n.parentElement) continue
            min = Math.min(min, parseFloat(getComputedStyle(n.parentElement).fontSize))
          }
        }
        return min
      })
      expect(smallest * 0.75).toBeGreaterThanOrEqual(7)
      // Nothing a card holds is cut off by the card's edge.
      const clipped = await page.evaluate(() =>
        [...document.querySelectorAll("[data-stops]")].filter((el) => el.scrollHeight > el.clientHeight + 1).length,
      )
      expect(clipped).toBe(0)
    })

    test("the link preview names the day and the time, and keeps the title as typed", async ({ request }) => {
      const html = await (await request.get(`/p/${SLUG}`)).text()
      const meta = (property: string) => html.match(new RegExp(`<meta property="${property}" content="([^"]*)"`))?.[1] ?? ""
      const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, "&")
      expect(decode(meta("og:title"))).toContain(TITLE)
      expect(decode(meta("og:description"))).toContain("sun, feb 7 · 7:30 pm")
    })
  })
}
