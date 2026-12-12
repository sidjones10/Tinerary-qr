import { mkdirSync } from "node:fs"
import { devices, expect, test, type Browser, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 93: the plans / photos switch has to do something.
 *
 * Four of five testers tapped it and saw the same feed, because almost no
 * plan had cover photos. Until a third of the plans on discover have them
 * (a site setting Sid can change) the switch is hidden and everyone gets the
 * plans view. When it shows, plans without a cover photo sit after the ones
 * with one in photos view. Hints follow the device (touch, keyboard), not
 * the screen width; → is only offered where it does something; the
 * "two ways to move" hint shows once per person, ever. A visitor not on the
 * plan sees its public cover photos on the plan page.
 */

const card = (n: number, location = `Town ${n}, Portugal`) => ({
  id: `0000000${n}-0000-4000-8000-000000000000`,
  slug: `trip-${n}-ab12`,
  title: `trip number ${n}`,
  kind: "trip",
  start_date: "2027-05-14",
  end_date: "2027-05-18",
  date_tbd: false,
  location,
  share_precise_location: true,
  image_url: null,
  author_id: "99999999-9999-4999-8999-999999999999",
  author_name: "maya",
  author_username: "maya",
  author_avatar_url: null,
  steals: 2,
  saves: 4,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})

const pic = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="${fill}"/></svg>`)}`
const photosFor = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `6666666${n}-0000-4000-8000-00000000000${i}`,
    itinerary_id: card(n).id,
    kind: "photo",
    url: pic(i % 2 ? "#cc8844" : "#224466"),
    position: i,
    under_review: false,
  }))

const SETTING = "discover.photos_switch_min_percent"
const setting = (percent: string) => [{ key: SETTING, title: "discover: photos switch threshold", body: percent }]

const toggle = (page: Page) => page.getByRole("group", { name: "discover view" })
const order = (page: Page) =>
  // Every plan has a slot in the feed; only the ones near the screen are drawn (story 88).
  page.locator("li[data-slide][data-plan]").evaluateAll((els) => els.map((el) => el.getAttribute("data-plan")))
const slide = (page: Page, n: number) => page.locator("li[data-slide]").filter({ has: page.locator(`[data-card-id="${card(n).id}"]`) })

async function openDiscover(page: Page, path = "/discover") {
  await page.goto(path)
  await expect(page.locator("li[data-slide]").first()).toBeVisible()
  // The setting and the cover photos arrive just after the cards.
  await page.waitForTimeout(400)
}

/** Every piece of text at twice its size (a phone's largest text setting), as in header-fits.spec.ts. */
const largestText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-93", { recursive: true })
  await page.screenshot({ path: `test-results/story-93/${name}.png` })
}

test.describe("the switch waits for photos", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
  })

  test("1 of 4 plans with photos: no switch, plans view, even from a ?view=photos link or a saved choice", async ({ page }) => {
    await resetMock(0, { itinerary_cover_media: photosFor(2, 3) }, { discover_cards: [card(1), card(2), card(3), card(4)] })
    await page.addInitScript(() => localStorage.setItem("tinerary.discover-view", "photos"))
    await openDiscover(page, "/discover?view=photos")
    await expect(toggle(page)).toHaveCount(0)
    await expect(page.locator("[data-media-card]")).toHaveCount(0)
    await expect(slide(page, 2)).toHaveAttribute("data-view", "plan")
    // The "3 photos" label would switch views; with no switch it is not offered.
    await expect(slide(page, 2).getByRole("button", { name: /photos/ })).toHaveCount(0)
    expect(await order(page)).toEqual([1, 2, 3, 4].map((n) => card(n).id))
  })

  test("no plan with photos: no switch", async ({ page }) => {
    await resetMock(0, {}, { discover_cards: [card(1), card(2)] })
    await openDiscover(page)
    await expect(toggle(page)).toHaveCount(0)
  })

  test("2 of 4 plans with photos: the switch shows, and photos view puts plans without a cover after the ones with one", async ({ page }) => {
    await resetMock(0, { itinerary_cover_media: [...photosFor(2, 2), ...photosFor(4, 3)] }, { discover_cards: [card(1), card(2), card(3), card(4)] })
    await openDiscover(page)
    await expect(toggle(page)).toBeVisible()
    // Plans view: the ranked order.
    expect(await order(page)).toEqual([1, 2, 3, 4].map((n) => card(n).id))
    await toggle(page).getByRole("button", { name: "photos" }).click()
    await expect(slide(page, 2)).toHaveAttribute("data-view", "media")
    expect(await order(page)).toEqual([2, 4, 1, 3].map((n) => card(n).id))
    await expect(slide(page, 1)).toHaveAttribute("data-view", "plan")
  })

  test("the threshold is a site setting: 0 always shows the switch, 100 needs every plan", async ({ page }) => {
    await resetMock(0, { itinerary_cover_media: photosFor(2, 3), site_content: setting("0") }, { discover_cards: [card(1), card(2), card(3), card(4)] })
    await openDiscover(page)
    await expect(toggle(page)).toBeVisible()

    await resetMock(0, { itinerary_cover_media: [...photosFor(1, 1), ...photosFor(2, 1), ...photosFor(3, 1)], site_content: setting("100") }, { discover_cards: [card(1), card(2), card(3), card(4)] })
    await openDiscover(page)
    await expect(toggle(page)).toHaveCount(0)
  })

  test("an admin changes the threshold on settings, and discover follows it", async ({ page, context, baseURL }) => {
    await resetMock(
      0,
      {
        profiles: [{ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin" }],
        itinerary_cover_media: photosFor(2, 3),
      },
      { discover_cards: [card(1), card(2), card(3), card(4)] },
    )
    await signIn(context, baseURL!)
    await page.goto("/admin/settings")
    const field = page.getByLabel("plans with cover photos (%)")
    await expect(field).toHaveValue("33")
    await field.fill("20")
    await page.locator("[data-photos-switch-setting]").getByRole("button", { name: "save" }).click()
    await expect(page.getByText("saved. discover uses it on the next visit.")).toBeVisible()
    const row = (await mock()).tables.site_content?.find((r: any) => r.key === SETTING)
    expect(row?.body).toBe("20")
    await openDiscover(page)
    await expect(toggle(page)).toBeVisible()
  })
})

test.describe("hints follow the device", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
  })

  const keysText = /arrow keys|press ↓|enter opens|→/

  async function onDevice(browser: Browser, baseURL: string, options: Parameters<Browser["newContext"]>[0]) {
    const context = await browser.newContext({ baseURL, bypassCSP: true, ...options })
    const page = await context.newPage()
    await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
    await openDiscover(page)
    return { context, page }
  }

  for (const [name, device] of [
    ["a phone", devices["iPhone 13"]],
    ["an android phone on its side", devices["Pixel 7 landscape"]],
    ["a tablet", devices["iPad (gen 7) landscape"]],
  ] as const) {
    test(`${name} never sees arrow-key instructions, even after a key press or a mouse move`, async ({ browser, baseURL }, info) => {
      test.skip(info.project.name !== "phone", "devices are set inside the test")
      await resetMock(0, {}, { discover_cards: [card(1, "Lisbon, Portugal"), card(2, "Lisbon, Portugal")] })
      const { context, page } = await onDevice(browser, baseURL!, device)
      await expect(page.getByText("swipe up for the next one").first()).toBeVisible()
      await page.keyboard.press("ArrowDown")
      await page.mouse.move(100, 100)
      await page.mouse.move(120, 140)
      await page.waitForTimeout(200)
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(keysText)
      await expect(page.locator('[data-hint="keys"]').filter({ visible: true })).toHaveCount(0)
      await context.close()
    })
  }

  for (const width of [375, 1024, 1280, 1440]) {
    test(`a computer without a touch screen never says swipe, before or after it is used (${width}px)`, async ({ browser, baseURL }, info) => {
      test.skip(info.project.name !== "desktop", "devices are set inside the test")
      await resetMock(0, {}, { discover_cards: [card(1, "Lisbon, Portugal"), card(2, "Lisbon, Portugal")] })
      const { context, page } = await onDevice(browser, baseURL!, { viewport: { width, height: 900 } })
      // Nothing done yet: already the keyboard hint.
      await expect(page.getByText("scroll or press ↓ for the next one").first()).toBeVisible()
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/swipe/)
      await context.close()
    })
  }

  test("a laptop with a touch screen has a keyboard: the arrow-key hint from the start", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", "devices are set inside the test")
    await resetMock(0, {}, { discover_cards: [card(1), card(2)] })
    // A Windows laptop: desktop browser, touch screen, reports a finger as its pointer.
    const { context, page } = await onDevice(browser, baseURL!, { viewport: { width: 1280, height: 800 }, hasTouch: true })
    await expect(page.getByText("scroll or press ↓ for the next one").first()).toBeVisible()
    await expect(page.locator('[data-hint="swipe"]').filter({ visible: true })).toHaveCount(0)
    await context.close()
  })

  test("→ is offered only on a card that has more: photo panels, or more plans for its place", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the arrow-key line is for keyboards")
    // Plan 1: alone in its town, no photos. Plans 2 and 3: both in Lisbon. Plan 4: alone, with photos.
    await resetMock(
      0,
      { itinerary_cover_media: photosFor(4, 2), site_content: setting("0") },
      { discover_cards: [card(1, "Porto, Portugal"), card(2, "Lisbon, Portugal"), card(3, "Lisbon, Portugal"), card(4, "Faro, Portugal")], discover_card_origins: [] },
    )
    await openDiscover(page)
    const line = page.locator('p[data-hint="keys"]').first()
    await expect(line).toBeVisible()
    await expect(line).not.toContainText("→")
    const down = async (n: number) => {
      await page.keyboard.press("ArrowDown")
      await expect(slide(page, n)).toBeInViewport({ ratio: 0.9 })
    }
    await down(2)
    await expect(line).toContainText("→ for more from that place.")
    await down(3)
    await down(4)
    // Plan 4 in plans view: no photo panels there, no other Faro plans.
    await expect(line).not.toContainText("→")
    await toggle(page).getByRole("button", { name: "photos" }).click()
    // Photos view puts plan 4 first; its photos are panels to move through.
    await expect(slide(page, 4)).toHaveAttribute("data-view", "media")
    await expect(slide(page, 4)).toBeInViewport({ ratio: 0.9 })
    await expect(line).toContainText("→ for its photos.")
  })
})

test.describe("the one-time hint", () => {
  const OPEN = "/discover?view=photos"

  test("signed in: seen once on one device, never again on another", async ({ browser, baseURL }) => {
    await resetMock(0, { itinerary_cover_media: [...photosFor(1, 2), ...photosFor(2, 2)] }, { discover_cards: [card(1), card(2)], discover_card_origins: [] })
    const first = await browser.newContext({ baseURL, bypassCSP: true })
    await signIn(first, baseURL!)
    const page = await first.newPage()
    await openDiscover(page, OPEN)
    const hint = page.getByRole("dialog", { name: "two ways to move" })
    await expect(hint).toBeVisible()
    await expect(hint).toContainText("you’ll only see this once.")
    await hint.getByRole("button", { name: "got it" }).click()
    await expect.poll(async () => (await mock()).users.find((u) => u.id === USER_ID)?.user_metadata?.discover_loop_hint_seen).toBe(true)
    await first.close()

    // A new browser: nothing on the device, but the account remembers.
    const second = await browser.newContext({ baseURL, bypassCSP: true })
    await signIn(second, baseURL!)
    const again = await second.newPage()
    await openDiscover(again, OPEN)
    await again.waitForTimeout(500)
    await expect(again.getByRole("dialog", { name: "two ways to move" })).toHaveCount(0)
    await second.close()
  })

  test("leaving without \"got it\" still counts as seen", async ({ page }) => {
    await resetMock(0, { itinerary_cover_media: [...photosFor(1, 2), ...photosFor(2, 2)] }, { discover_cards: [card(1), card(2)], discover_card_origins: [] })
    await openDiscover(page, OPEN)
    await expect(page.getByRole("dialog", { name: "two ways to move" })).toBeVisible()
    await page.reload()
    await expect(page.locator("li[data-slide]").first()).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByRole("dialog", { name: "two ways to move" })).toHaveCount(0)
  })
})

test.describe("nothing cut off at laptop widths", () => {
  for (const width of [1024, 1280, 1440]) {
    for (const big of [false, true]) {
      test(`${width}px${big ? ", largest text" : ""}: every button sits inside the card and the screen`, async ({ browser, baseURL }, info) => {
        test.skip(info.project.name !== "desktop", "sizes are set inside the test")
        await resetMock(
          0,
          { itinerary_cover_media: photosFor(1, 2), site_content: setting("0") },
          { discover_cards: [card(1, "Bangkok, Chiang Mai and Koh Tao, Thailand"), card(2, "Bangkok, Thailand"), card(3)], discover_card_origins: [] },
        )
        const context = await browser.newContext({ baseURL, bypassCSP: true, viewport: { width, height: 760 } })
        const page = await context.newPage()
        await page.addInitScript(() => localStorage.setItem("discover_loop_hint_seen", "1"))
        await openDiscover(page)
        await page.mouse.move(5, 5)
        if (big) await largestText(page)
        await page.waitForTimeout(200)
        await expect(page.getByRole("group", { name: "move through discover" }).getByRole("button", { name: "next plan" })).toBeVisible()
        const outside = await page.evaluate(() => {
          const bad: string[] = []
          const card = document.querySelector<HTMLElement>("li[data-slide] [data-card-id]")!
          const box = card.getBoundingClientRect()
          // The card's own scrollbar is not room a button can use.
          const right = box.left + card.clientLeft + card.clientWidth
          for (const el of card.querySelectorAll<HTMLElement>("button, a")) {
            const r = el.getBoundingClientRect()
            if (!el.offsetParent || r.width === 0) continue
            if (r.right > right + 0.5) bad.push(`card: ${el.textContent?.trim()} ${Math.round(r.right)} > ${Math.round(right)}`)
          }
          for (const el of document.querySelectorAll<HTMLElement>("[aria-label=\"move through discover\"] button")) {
            const r = el.getBoundingClientRect()
            if (!el.offsetParent) continue
            if (r.right > document.documentElement.clientWidth) bad.push(`side: ${el.textContent?.trim()} ${Math.round(r.right)}`)
            if (el.scrollWidth > el.clientWidth + 1) bad.push(`side text cut: ${el.textContent?.trim()}`)
          }
          return bad
        })
        await shot(page, `discover-${width}${big ? "-largest-text" : ""}`)
        expect(outside).toEqual([])
        await context.close()
      })
    }
  }
})

test.describe("a visitor on the plan page", () => {
  const TRIP_ID = "93939393-9393-4939-8939-939393939393"
  const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
  const SLUG = "big-bend-road-trip"
  const cover = (i: number) => ({ id: `93939393-0000-4000-8000-00000000000${i}`, itinerary_id: TRIP_ID, kind: "photo", url: pic(["#224466", "#cc8844", "#448866"][i]), position: i, under_review: false })

  const seed = (owner = OWNER) =>
    resetMock(
      0,
      {
        profiles: [{ id: USER_ID, name: "Dani", username: "dani" }],
        itineraries: [
          {
            id: TRIP_ID, slug: SLUG, title: "big bend road trip", kind: "trip", location: "Big Bend, TX",
            start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false, user_id: owner,
            is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago",
          },
        ],
        activities: [{ id: "93939393-9393-4939-8939-000000000001", itinerary_id: TRIP_ID, user_id: owner, title: "santa elena canyon", day: 1, order_index: 0, start_time: "2027-03-05T16:00:00Z" }],
        itinerary_cover_media: [cover(0), cover(1), cover(2)],
      },
      {
        resolve_trip_slug: TRIP_ID,
        trip_exists: true,
        trip_owner_card: [{ name: "Sid", avatar_url: null, profile_open: true }],
        trip_extras: {
          role: "visitor",
          you: null,
          on_discover: true,
          photos_public: false,
          currency: "USD",
          on: { photos: true, packing: false, expenses: false, comments: false },
          photos: [],
        },
      },
    )

  test("sees the public cover photos, in order and labelled, and no group photos", async ({ page }, info) => {
    await seed()
    await page.goto(`/p/${SLUG}`)
    const section = page.locator("[data-cover-photos]")
    await expect(section).toBeVisible()
    await expect(section.getByRole("heading", { name: "photos" })).toBeVisible()
    await expect(section.locator("figcaption")).toHaveText(["photo 1 of 3", "photo 2 of 3", "photo 3 of 3"])
    await expect(section.getByRole("img", { name: "photo 1 of 3 for big bend road trip" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "extras" })).toHaveCount(0)
    await section.scrollIntoViewIfNeeded()
    await shot(page, `visitor-cover-photos-${info.project.name}`)
    await largestText(page)
    const fits = await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
    expect(fits).toBe(true)
    await shot(page, `visitor-cover-photos-largest-text-${info.project.name}`)
  })

  test("the owner doesn't get this section (they have the cover page and the group album)", async ({ page, context, baseURL }) => {
    await seed(USER_ID)
    await signIn(context, baseURL!)
    await page.goto(`/p/${SLUG}`)
    await expect(page.getByRole("heading", { name: "big bend road trip" }).first()).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator("[data-cover-photos]")).toHaveCount(0)
  })
})
