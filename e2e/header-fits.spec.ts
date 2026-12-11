import { expect, test, type Page } from "@playwright/test"
import { resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 55: "start something" is always on screen.
 *
 * Every page with the header is opened three ways: as it is, at 200% browser
 * zoom, and with all text at twice its size (what a phone's largest text
 * setting does). On each, "start something" is visible and can be tapped,
 * the way into the other pages is too (the "menu" button, or the links
 * themselves where the wide bar still fits), and the header never runs off
 * the side of the screen.
 */

const TRIP_ID = "88888888-8888-4888-8888-888888888888"
const SLUG = "header-trip-ab12"

/** Pages with the header. A page that sends a visitor elsewhere is checked where it lands. */
const PAGES = [
  "/",
  "/discover",
  "/explore",
  "/explore?q=tacos",
  "/search",
  `/p/${SLUG}`,
  "/auth",
  "/auth/forgot-password",
  "/notifications",
  "/settings",
  "/saved",
  "/liked",
  "/dashboard",
  "/messages",
  "/about",
  "/pricing",
  "/press",
  "/terms",
  "/privacy",
  "/creators",
  "/auteurs",
  "/journal",
  "/business",
  "/deals",
  "/coming-soon",
  "/no-such-page",
]

function seed() {
  return resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Bartholomew-Alexander Featherstonehaugh", username: "tester" }],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "austin weekend", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: USER_ID, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago" },
      ],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: "sam", avatar_url: null, profile_open: true }] },
  )
}

/** Every piece of text at twice its size, whatever unit it was written in. */
async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

/** What is wrong with the header on this page, or [] when nothing is. */
async function headerProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = []
    const header = document.querySelector("header")
    if (!header) return ["no header"]
    const width = document.documentElement.clientWidth
    const shown = (el: Element) => {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && !el.closest("[inert]")
    }
    const tappable = (el: Element, what: string) => {
      const box = el.getBoundingClientRect()
      if (box.left < -0.5 || box.right > width + 0.5) problems.push(`${what} runs off the screen (${Math.round(box.left)} to ${Math.round(box.right)} of ${width})`)
      if (box.height < 43.5) problems.push(`${what} is only ${Math.round(box.height)}px tall`)
      const hit = document.elementFromPoint(Math.min(width - 1, Math.max(0, box.left + box.width / 2)), box.top + box.height / 2)
      if (!hit || !(el === hit || el.contains(hit))) problems.push(`${what} is covered`)
    }
    const starts = [...header.querySelectorAll('a[href^="/start"]')].filter(shown)
    if (starts.length !== 1) problems.push(`${starts.length} "start something" buttons showing`)
    else {
      if (!/start something/.test(starts[0].textContent ?? "")) problems.push(`"start something" lost its words`)
      tappable(starts[0], `"start something"`)
    }
    const menu = [...header.querySelectorAll("button[aria-controls]")].filter(shown).find((b) => /menu/.test(b.textContent ?? ""))
    const wide = header.querySelector('[data-bar="wide"]')
    if (menu) tappable(menu, `"menu"`)
    else if (wide && shown(wide)) {
      // The wide bar: every link in it has to be on the screen.
      for (const link of wide.querySelectorAll("a, button")) if (shown(link)) tappable(link, `"${(link.textContent ?? "").trim() || link.getAttribute("aria-label")}"`)
    } else problems.push(`no "menu" button and no links`)
    if (header.scrollWidth > header.clientWidth + 1) problems.push(`the header is ${header.scrollWidth}px wide in a ${header.clientWidth}px window`)
    return problems
  })
}

/** The header is on the page and knows who is looking. */
async function settled(page: Page) {
  await page.locator("header").first().waitFor({ state: "attached", timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector("header [role=status]"), null, { timeout: 15000 })
}

async function checkEveryPage(page: Page, prepare?: (page: Page) => Promise<void>, needsMenu = false) {
  const wrong: string[] = []
  for (const path of PAGES) {
    await page.goto(path)
    // A page that sends the visitor elsewhere (a signed-out /messages goes to
    // sign in) can be caught between the two pages, with no header yet. Look
    // again once it has landed; a page that really has no header still fails.
    let problems: string[] = []
    for (let attempt = 0; attempt < 3; attempt++) {
      await settled(page).catch(() => {})
      if (prepare) await prepare(page).catch(() => {})
      await page.waitForTimeout(150)
      problems = await headerProblems(page).catch(() => ["no header"])
      if (!problems.includes("no header")) break
      await page.waitForLoadState("networkidle").catch(() => {})
    }
    if (needsMenu && !(await page.locator('header button[aria-controls]:visible', { hasText: "menu" }).count())) problems.push(`no "menu" button`)
    for (const p of problems) wrong.push(`${path}: ${p}`)
  }
  expect(wrong).toEqual([])
}

for (const who of ["signed out", "signed in"] as const) {
  test.describe(who, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await seed()
      if (who === "signed in") await signIn(context, baseURL!)
    })

    test("as it is", async ({ page }) => {
      test.setTimeout(240_000)
      await checkEveryPage(page)
    })

    test("at 200% browser zoom", async ({ browser, baseURL, viewport }, info) => {
      test.setTimeout(240_000)
      // Zooming to 200% halves the room a page has and doubles how big it is drawn.
      const context = await browser.newContext({ baseURL, viewport: { width: Math.round(viewport!.width / 2), height: Math.round(viewport!.height / 2) }, deviceScaleFactor: 2 })
      if (who === "signed in") await signIn(context, baseURL!)
      const page = await context.newPage()
      await checkEveryPage(page, undefined, true)
      await page.goto("/")
      await page.screenshot({ path: info.outputPath("zoom.png") })
      await context.close()
    })

    test("with all text at twice its size", async ({ page }, info) => {
      test.setTimeout(240_000)
      await checkEveryPage(page, doubleAllText, true)
      await page.goto("/")
      await settled(page)
      await doubleAllText(page)
      await page.waitForTimeout(150)
      await page.screenshot({ path: info.outputPath("text.png") })
    })

    test("the menu opens and holds every link, even when the bar has wrapped", async ({ page }) => {
      await page.goto("/")
      await settled(page)
      await doubleAllText(page)
      await page.locator("header button[aria-controls]:visible", { hasText: "menu" }).click()
      const menu = page.locator("header").getByRole("link", { name: /^explore/ }).filter({ visible: true })
      await expect(menu).toBeVisible()
      await expect(page.locator("header").getByRole("link", { name: /^discover/ }).filter({ visible: true })).toBeVisible()
    })
  })
}
