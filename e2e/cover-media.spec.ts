import { expect, test, type Locator, type Page } from "@playwright/test"
import { bringCard, mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 66: discover cards lead with the owner's photos.
 *
 * A card with cover media is a row of panels moved through sideways: the
 * photos, full-bleed, then the plan card. The title, type and author sit on
 * every panel over a solid scrim, and "steal this trip" is on every panel.
 * Only the first photo loads with the card; the rest load when the card is
 * close to the screen. Every public card has a labelled "report"; reported
 * photos leave discover until an admin looks.
 */

const OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const id = (n: number) => `6666666${n}-0000-4000-8000-000000000000`
const pic = (label: string, color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="${color}"/><text x="20" y="400" font-size="40">${label}</text></svg>`)}`

const card = (n: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: id(n),
  slug: `plan-${n}-ab12`,
  title,
  kind: "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  location: "Amsterdam, Netherlands",
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "maya",
  author_username: "maya",
  author_avatar_url: null,
  steals: 2,
  saves: 4,
  saved: false,
  stop_count: 9,
  first_stops: ["stroopwafels at the market", "canal boat, bring snacks", "vondelpark picnic"],
  ...extra,
})

const media = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `7777777${n}-0000-4000-8000-00000000000${i}`,
    itinerary_id: id(n),
    kind: "photo",
    url: pic(`plan ${n} photo ${i + 1}`, i % 2 ? "#ffffff" : "#222222"),
    position: i,
    under_review: false,
  }))

const CARDS = [
  card(1, "4 days in amsterdam, canals and cheap eats"),
  card(2, "amsterdam with my mom, the slow version"),
  card(3, "48 hours, bikes only"),
  card(4, "king's day on the canals"),
]

// Story 101's one-time full-screen hint is tested in discover-full-screen.spec.ts.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("discover_full_hint_seen", "1"))
})

async function seed() {
  await resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t" },
        { id: OWNER, name: "maya", username: "maya" },
      ],
      itineraries: CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true })),
      // Plan 1: three photos. Plan 2: none. Plan 4, far down: two.
      itinerary_cover_media: [...media(1, 3), ...media(4, 2)],
    },
    { discover_cards: CARDS },
  )
}

const cardFor = (page: Page, title: string) => page.locator("[data-card-id]").filter({ has: page.getByRole("heading", { name: title }) }).first()
const panels = (c: Locator) => c.locator("[data-panel]")

/** Every piece of text at twice its size (as in e2e/pinned-bar.spec.ts), lines spaced to match. */
async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __doubled?: boolean }
    if (w.__doubled) return
    w.__doubled = true
    const set = (el: HTMLElement) => {
      el.style.setProperty("font-size", el.dataset.doubled!, "important")
      if (el.dataset.doubledLine) el.style.setProperty("line-height", el.dataset.doubledLine, "important")
    }
    const double = (fresh: HTMLElement[]) => {
      // Read each new element's own size with nothing doubled, then double it all again.
      const done = [...document.querySelectorAll<HTMLElement>("[data-doubled]")]
      done.forEach((el) => {
        el.style.removeProperty("font-size")
        el.style.removeProperty("line-height")
      })
      document.documentElement.style.fontSize = ""
      const sizes = fresh.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
      document.documentElement.style.fontSize = "200%"
      done.forEach(set)
      fresh.forEach((el, i) => {
        const [size, line] = sizes[i]
        el.dataset.doubled = `${size * 2}px`
        if (line.endsWith("px")) el.dataset.doubledLine = `${parseFloat(line) * 2}px`
        set(el)
      })
    }
    double([...document.querySelectorAll<HTMLElement>("body *")])
    new MutationObserver((records) => {
      const fresh = new Set<HTMLElement>()
      for (const r of records)
        for (const n of r.addedNodes)
          if (n instanceof HTMLElement) [n, ...n.querySelectorAll<HTMLElement>("*")].forEach((el) => !el.dataset.doubled && fresh.add(el))
      if (fresh.size) double([...fresh])
    }).observe(document.body, { childList: true, subtree: true })
  })
  // The feed sizes itself to the screen when it loads; a phone set to its
  // largest text loads that way, so let it measure again.
  await page.evaluate(() => window.dispatchEvent(new Event("resize")))
  await page.waitForTimeout(300)
}

test.beforeEach(async () => {
  await seed()
})

for (const signedIn of [false, true]) {
  test(`${signedIn ? "signed in" : "signed out"}: a card with photos is the photos, then the plan`, async ({ page, context, baseURL }) => {
    if (signedIn) await signIn(context, baseURL!)
    await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
    const first = cardFor(page, CARDS[0].title)
    await expect(first).toBeVisible()
    await expect(panels(first)).toHaveCount(4)
    await expect(panels(first).nth(0)).toHaveAttribute("aria-label", "photo 1 of 3")
    await expect(panels(first).nth(3)).toHaveAttribute("aria-label", "the trip")
    // The plan panel is the plan card, with its stops.
    await expect(panels(first).nth(3).getByText("vondelpark picnic")).toBeAttached()

    // Title, type, author and "steal this trip" on every panel.
    for (let i = 0; i < 4; i++) {
      const panel = panels(first).nth(i)
      await expect(panel.getByText(CARDS[0].title, { exact: true })).toBeAttached()
      await expect(panel.getByText("trip", { exact: true })).toBeAttached()
      await expect(panel.getByText("maya", { exact: false }).first()).toBeAttached()
      await expect(panel.getByRole("link", { name: "steal this trip" })).toHaveAttribute("href", `/steal/${id(1)}`)
      // Story 101: report is in the "more" menu on every panel.
      await expect(panel.getByRole("button", { name: "more", exact: true })).toBeAttached()
    }

    // A card with no cover media is one panel: the gradient (story 101).
    const second = cardFor(page, CARDS[1].title)
    await expect(panels(second)).toHaveCount(1)
    await expect(panels(second).first()).toHaveAttribute("data-panel", "gradient")
    await expect(second.getByRole("link", { name: "steal this trip" })).toHaveCount(1)
    await expect(second.getByRole("button", { name: "more", exact: true })).toHaveCount(1)
  })
}

test("only the first photo loads with the card; the rest wait until the card is close", async ({ page }) => {
  await mock({ seed: { itinerary_cover_media: [...media(2, 1), ...media(3, 1)] } })
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  await expect(cardFor(page, CARDS[0].title)).toBeVisible()
  const far = page.locator(`[data-card-id="${id(4)}"]`)
  // Story 88: three plans away it is an empty slot, with nothing fetched.
  await expect(far).toHaveCount(0)
  // Two plans away it is drawn, with its first photo only.
  await page.keyboard.press("ArrowDown")
  await expect(far).toBeAttached()
  await expect(far.locator("img[data-cover]")).toHaveCount(1)
  // Bring it on screen: the second photo is fetched now.
  await bringCard(page, id(4))
  await expect(far.locator("img[data-cover]")).toHaveCount(2)
})

test("words on a photo sit on a solid scrim", async ({ page }) => {
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  const band = cardFor(page, CARDS[0].title).locator("[data-scrim]").first()
  await expect(band).toBeVisible()
  const bg = await band.evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(bg).toBe("rgba(31, 20, 32, 0.8)")
})

test("moving sideways: swipe on a phone, keys and buttons with a mouse", async ({ page }, info) => {
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  const first = cardFor(page, CARDS[0].title)
  await expect(first).toBeVisible()
  const row = first.locator("[data-panels]")
  if (info.project.name === "phone") {
    await row.evaluate((el) => el.scrollTo({ left: el.clientWidth * 3 }))
  } else {
    await page.mouse.move(10, 10)
    await page.keyboard.press("ArrowRight")
    await expect(panels(first).nth(1)).toBeInViewport({ ratio: 0.9 })
    await page.getByRole("button", { name: "next photo" }).click()
    await expect(panels(first).nth(2)).toBeInViewport({ ratio: 0.9 })
    await page.keyboard.press("ArrowRight")
  }
  await expect(panels(first).nth(3)).toBeInViewport({ ratio: 0.9 })
  await expect(panels(first).nth(3).getByText("vondelpark picnic")).toBeVisible()
})

test("at the largest text size the title, author and steal button still fit on a photo", async ({ page }, info) => {
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  const first = cardFor(page, CARDS[0].title)
  await expect(first).toBeVisible()
  await doubleAllText(page)
  const panel = panels(first).nth(0)
  // Everything above the feed is bigger too, so the card starts lower down.
  await page.locator("[data-slide]").first().evaluate((el) => el.scrollIntoView({ block: "end" }))
  await page.screenshot({ path: `test-results/cover-media-largest-${info.project.name}.png` })
  // Each can be brought on screen inside the card, however short the card is.
  for (const target of [
    panel.getByText(CARDS[0].title, { exact: true }),
    panel.getByText("made by maya"),
    panel.getByRole("link", { name: "steal this trip" }),
  ]) {
    await target.scrollIntoViewIfNeeded()
    await expect(target).toBeInViewport()
    const box = (await target.boundingBox())!
    const cardBox = (await first.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(cardBox.y - 1)
    expect(box.y + box.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1)
  }
  await page.screenshot({ path: `test-results/cover-media-largest-${info.project.name}-steal.png` })
})

test("signed out, report asks you to sign in first", async ({ page }) => {
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  const first = cardFor(page, CARDS[0].title)
  await panels(first).nth(0).getByRole("button", { name: "more", exact: true }).click()
  await page.getByRole("menuitem", { name: /^report/ }).click()
  const sheet = page.getByRole("dialog").filter({ hasText: "report" }).last()
  await expect(sheet.getByRole("link", { name: "sign in to report" })).toBeVisible()
})

test("signed in, reporting a card takes its photos off discover", async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!)
  await page.goto("/discover?view=full") // story 101: cover photos are shown in full screen
  const first = cardFor(page, CARDS[0].title)
  await panels(first).nth(0).getByRole("button", { name: "more", exact: true }).click()
  await page.getByRole("menuitem", { name: /^report/ }).click()
  const sheet = page.getByRole("dialog").filter({ hasText: "report" }).last()
  await sheet.getByRole("radio", { name: "someone else’s photo" }).check()
  await sheet.getByRole("button", { name: "send report" }).click()
  await expect(sheet.getByText("thanks. its photos are off discover until we've looked.")).toBeVisible()
  const { tables } = await mock()
  expect(tables.itinerary_reports).toEqual([expect.objectContaining({ itinerary_id: id(1), reason: "copyright", reporter_id: USER_ID })])
  await sheet.getByRole("button", { name: "done" }).click()
  // Its photos are gone from this card; the plan stays, on the gradient.
  await expect(panels(cardFor(page, CARDS[0].title))).toHaveCount(1)
  await expect(panels(cardFor(page, CARDS[0].title)).first()).toHaveAttribute("data-panel", "gradient")
})

test.describe("the owner picks cover media", () => {
  const TRIP = id(1)
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
    "base64",
  )
  const ownTrip = async (ownerId: string) => {
    await resetMock(
      0,
      {
        profiles: [{ id: USER_ID, name: "Tess", username: "tess_t" }],
        itineraries: [{ id: TRIP, slug: "plan-1-ab12", title: CARDS[0].title, kind: "trip", user_id: ownerId, is_public: true, show_on_discover: true, location: "Amsterdam", start_date: "2027-05-02", end_date: "2027-05-05" }],
        itinerary_cover_media: [],
      },
      { set_cover_media: [] },
    )
  }

  test("adds a photo, sees it labelled public, and saves", async ({ page, context, baseURL }) => {
    await ownTrip(USER_ID)
    await signIn(context, baseURL!)
    await page.goto(`/cover/${TRIP}`)
    await expect(page.getByRole("heading", { name: "cover media" })).toBeVisible()
    await expect(page.getByText("public. shown on discover.")).toBeVisible()
    await page.locator('input[type="file"]').setInputFiles({ name: "canal.png", mimeType: "image/png", buffer: png })
    await expect(page.getByText("photo 1 · the cover")).toBeVisible()
    await page.getByRole("button", { name: "save cover" }).click()
    await expect(page.getByRole("status").filter({ hasText: /^saved$/ })).toBeVisible()
    const { log } = await mock()
    const call = log.find((l) => l.method === "RPC" && l.table === "set_cover_media")
    expect(call?.body.p_itinerary_id).toBe(TRIP)
    expect(call?.body.p_items).toHaveLength(1)
    expect(call?.body.p_items[0].storage_path).toMatch(new RegExp(`^${TRIP}/[0-9a-f-]+\\.jpg$`))
    // The photo went to the trip's own folder in the cover-media bucket.
    expect(log.some((l) => l.table === "storage" && l.body.path.includes(`/cover-media/${TRIP}/`) && l.body.bytes > 0)).toBe(true)
  })

  test("someone else's trip can't be changed", async ({ page, context, baseURL }) => {
    await ownTrip(OWNER)
    await signIn(context, baseURL!)
    await page.goto(`/cover/${TRIP}`)
    await expect(page.getByText("only the person who made this can change its cover.")).toBeVisible()
    await expect(page.getByRole("button", { name: "save cover" })).toHaveCount(0)
  })
})
