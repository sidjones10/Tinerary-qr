import { mkdirSync } from "node:fs"
import { expect, test, type Browser, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 108: the page never ends up narrower than the screen.
 *
 * On a phone, anything that sticks out past the right edge (even an invisible
 * screen-reader label inside a card that is scrolled out of a side-scrolling
 * row) makes Chrome lay the page out wider than the screen, and pinching out
 * then shrinks the app into the left half with blank space beside it.
 *
 * Every page is opened as a phone at 320, 360, 390 and 430px wide, upright and
 * on its side, with text as it is and at twice its size, signed in and out. On
 * each, the page is laid out exactly as wide as the screen and has nothing to
 * scroll sideways. Zooming in stays allowed.
 */

const OWNER = "abababab-abab-4bab-8bab-abababab0108"
const TRIP_ID = "10810108-0000-4000-8000-000000000001"
const SLUG = "width-trip-ab12"

const PAGES = ["/", "/dashboard", "/discover", "/discover?view=full", "/explore", `/p/${SLUG}`, "/start", "/settings", "/notifications", "/profile", `/user/${OWNER}`, "/admin"]

const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
]
const ORIENTATIONS = ["upright", "on its side"] as const

const homePlan = (n: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: `10810101-${String(n).padStart(4, "0")}-4000-8000-000000000000`,
  slug: `width-${n}-ab12`,
  title,
  kind: "trip",
  start_date: "2027-03-12",
  end_date: "2027-03-14",
  date_tbd: false,
  location: "New Orleans",
  is_public: true,
  is_owner: true,
  host_name: "Tess",
  stolen_from_name: "Winston",
  my_answer: null,
  going_names: ["Tess"],
  going_count: 1,
  created_at: "2026-12-01",
  ...extra,
})
// Like Sid's home: a next-up trip, two drafts, three more with dates and two with none, so every row scrolls sideways.
const HOME_PLANS = [
  homePlan(1, "Big Bend road trip from San Antonio", { start_date: "2027-02-26", end_date: "2027-02-28" }),
  homePlan(2, "stolen NOLA round 4"),
  homePlan(3, "CDMX", { start_date: "2027-05-02", end_date: "2027-05-04" }),
  homePlan(4, "another one", { start_date: "2027-06-02", end_date: "2027-06-04" }),
  homePlan(5, "knight out in mont saint-michel", { start_date: null, end_date: null, date_tbd: true }),
  homePlan(6, "slow weekend", { start_date: null, end_date: null, date_tbd: true }),
  homePlan(7, "last year", { start_date: "2025-01-01", end_date: "2025-01-02" }),
]
const draft = (n: number, title: string) => ({ id: `10810102-${String(n).padStart(4, "0")}-4000-8000-000000000000`, user_id: USER_ID, title, is_published: false, updated_at: "2026-12-11T00:00:00Z", content: { kind: "trip", title, days: [] } })

const card = (n: number, title: string, location: string) => ({
  id: `10810103-${String(n).padStart(4, "0")}-4000-8000-000000000000`,
  slug: `width-card-${n}-ab12`,
  title,
  kind: "trip",
  start_date: "2027-05-02",
  end_date: "2027-05-05",
  date_tbd: false,
  location,
  share_precise_location: true,
  image_url: null,
  author_id: OWNER,
  author_name: "jo",
  author_username: "jo",
  author_avatar_url: null,
  steals: 0,
  saves: 0,
  saved: false,
  stop_count: 3,
  first_stops: ["one", "two", "three"],
})
const CARDS = [card(1, "lisbon one", "lisbon, portugal"), card(2, "marfa alone", "marfa, texas"), card(3, "lisbon two", "lisbon, portugal")]

function seed() {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin", created_at: "2026-01-01T00:00:00Z" },
        { id: OWNER, name: "jo", username: "jo" },
      ],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "austin weekend with a much longer name than usual", kind: "trip", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false, user_id: OWNER, is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago" },
        ...CARDS.map((c) => ({ id: c.id, slug: c.slug, title: c.title, user_id: OWNER, is_public: true, show_on_discover: true, location: c.location })),
      ],
      drafts: [draft(1, "weekend away"), draft(2, "ski trip")],
    },
    {
      home_plans: HOME_PLANS,
      discover_cards: CARDS,
      log_discover_event: null,
      discover_card_origins: [],
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "jo", avatar_url: null, profile_open: true }],
    },
  )
}

/** Every piece of text at twice its size: what a phone's largest text setting does. */
async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

/** How wide the page is laid out, and what sticks out past the right edge of the screen. */
function measure(page: Page) {
  return page.evaluate(() => {
    const screen = document.documentElement.clientWidth
    const past: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.right <= window.innerWidth + 0.5) continue
      if (past.length < 5) past.push(`${el.tagName.toLowerCase()}${el.getAttribute("class") ? `.${String(el.getAttribute("class")).split(" ").slice(0, 4).join(".")}` : ""} ends at ${Math.round(box.right)}`)
    }
    return { layout: window.innerWidth, screen, scroll: document.documentElement.scrollWidth, past }
  })
}

async function checkPages(browser: Browser, baseURL: string, size: { width: number; height: number }, orientation: (typeof ORIENTATIONS)[number], signedIn: boolean, shots: string) {
  const wrong: string[] = []
  {
    const viewport = orientation === "upright" ? size : { width: size.height, height: size.width }
    // A real phone: the viewport tag is honoured and the page can be pinched.
    const context = await browser.newContext({ baseURL, viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    if (signedIn) await signIn(context, baseURL)
    const page = await context.newPage()
    for (const path of PAGES) {
      for (const text of ["as it is", "at twice its size"] as const) {
        await page.goto(path)
        await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {})
        await page.waitForTimeout(400)
        if (text === "at twice its size") {
          await doubleAllText(page)
          await page.waitForTimeout(200)
        }
        const m = await measure(page)
        const where = `${path} at ${viewport.width}×${viewport.height}, text ${text}`
        if (m.layout !== viewport.width) wrong.push(`${where}: laid out ${m.layout}px wide on a ${viewport.width}px screen (${m.past.join("; ")})`)
        else if (m.scroll > m.screen) wrong.push(`${where}: scrolls sideways (${m.scroll}px in ${m.screen}px)`)
        if (path === "/dashboard" && size.width === 360 && orientation === "upright") await page.screenshot({ path: `${shots}/dashboard-360-${text.replace(/ /g, "-")}-${signedIn ? "in" : "out"}.png` })
      }
    }
    // Zooming in is still allowed.
    const tag = await page.locator('meta[name="viewport"]').getAttribute("content")
    expect(tag).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\b/)
    await context.close()
  }
  expect(wrong).toEqual([])
}

for (const signedIn of [false, true]) {
  for (const size of SIZES) for (const orientation of ORIENTATIONS) {
    test(`every page fits a ${size.width}px phone ${orientation}, ${signedIn ? "signed in" : "signed out"}`, async ({ browser, baseURL }, info) => {
      test.skip(info.project.name !== "phone", "the sizes are set here")
      test.setTimeout(240_000)
      await seed()
      const shots = "test-results/story-108"
      mkdirSync(shots, { recursive: true })
      await checkPages(browser, baseURL!, size, orientation, signedIn, shots)
    })
  }
}
