import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 74: the pinned bar leaves room to read.
 *
 * On a phone, the bar pinned to the bottom of a plan's page takes at most a
 * quarter of the screen's height, at any text size. When what it holds needs
 * more than that, it shows one line ("are you in?" and a button that opens
 * the choices). It never covers the last stop: the page keeps a gap under
 * the plan the same height as the bar.
 */

const TRIP_ID = "74747474-7474-4747-8747-747474747474"
const OTHER_OWNER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const SLUG = "long-weekend-ab12"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")
const STOPS = ["coffee at merit", "barton springs", "tacos at veracruz", "the contemporary", "rainey street", "last stop: late night queso"]

function seed(ownerId: string) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t" },
        { id: OTHER_OWNER, name: "Rosalind", username: "rosalind" },
      ],
      itineraries: [
        { id: TRIP_ID, slug: SLUG, title: "long weekend", kind: "event", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-05", date_tbd: false, user_id: ownerId, is_public: true, show_on_discover: false, share_precise_location: true, timezone: "America/Chicago" },
      ],
      activities: STOPS.map((title, i) => ({
        id: `74000000-0000-4000-8000-00000000000${i}`,
        itinerary_id: TRIP_ID,
        user_id: ownerId,
        title,
        start_time: `2027-03-05T${String(15 + i).padStart(2, "0")}:00:00+00:00`,
        order_index: i,
        day: null,
        location: null,
        description: null,
      })),
      guest_rsvps: [],
    },
    { resolve_trip_slug: TRIP_ID, trip_exists: true, trip_owner_card: [{ name: ownerId === USER_ID ? "Tess" : "Rosalind", avatar_url: null, profile_open: true }] },
  )
}

/**
 * Every piece of text at twice its size, whatever unit it was written in (what
 * a phone's largest text setting does), lines spaced to match, including
 * whatever appears later.
 */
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
  await page.waitForTimeout(300)
}

const bar = (page: Page) => page.locator("[data-pinned-bar]")

/** What is wrong with the bar on this page, or [] when nothing is. */
async function barProblems(page: Page): Promise<string[]> {
  // The bar settles a frame after its content changes size.
  await page.waitForTimeout(250)
  return page.evaluate((lastStop) => {
    const problems: string[] = []
    const el = document.querySelector<HTMLElement>("[data-pinned-bar]")
    if (!el) return ["no pinned bar"]
    const box = el.getBoundingClientRect()
    const screen = window.innerHeight
    if (box.height > screen / 4 + 1) problems.push(`the bar is ${Math.round(box.height)}px tall on a ${screen}px screen (${Math.round((box.height / screen) * 100)}%)`)
    const gap = document.querySelector<HTMLElement>("[data-pinned-gap]")
    if (!gap) problems.push("no gap under the page")
    else if (Math.abs(gap.offsetHeight - box.height) > 1) problems.push(`the gap under the page is ${gap.offsetHeight}px for a ${Math.round(box.height)}px bar`)
    // Scrolled all the way down, the last stop sits above the bar.
    window.scrollTo(0, document.documentElement.scrollHeight)
    const stop = [...document.querySelectorAll("main *")].find((n) => n.childElementCount === 0 && n.textContent?.trim() === lastStop)
    if (!stop) problems.push("the last stop is not on the page")
    else {
      const bottom = stop.getBoundingClientRect().bottom
      const top = el.getBoundingClientRect().top
      if (bottom > top + 0.5) problems.push(`the bar covers the last stop (stop ends at ${Math.round(bottom)}, bar starts at ${Math.round(top)})`)
    }
    window.scrollTo(0, 0)
    return problems
  }, STOPS[STOPS.length - 1])
}

const choices = (page: Page) => page.getByRole("group", { name: "your answer" }).filter({ visible: true })

test.describe("on a phone", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "phone", "the bar is for phone-width screens"))

  for (const size of ["as it is", "at the largest text size"] as const) {
    test.describe(size, () => {
      const prepare = (page: Page) => (size === "as it is" ? Promise.resolve() : doubleAllText(page))

      test("a guest with the shared link: the bar fits and the choices are one tap away", async ({ page }) => {
        await seed(OTHER_OWNER)
        await page.goto(`/p/${SHARE_LINK}`)
        await expect(bar(page).getByText("are you in?").filter({ visible: true })).toBeVisible()
        await prepare(page)
        expect(await barProblems(page)).toEqual([])

        // The choices are in the bar, or behind the button that opens them.
        if (size !== "as it is" || !(await choices(page).count())) {
          await expect(bar(page).getByText("are you in?").filter({ visible: true })).toBeVisible()
          await bar(page).getByRole("button", { name: "answer" }).click()
        }
        await expect(choices(page)).toBeVisible()
        await choices(page).getByRole("button", { name: "i’m in", exact: true }).click()

        // The first name step needs room: it opens above the page, and the bar still fits.
        const name = page.getByLabel("your first name").filter({ visible: true })
        await expect(name).toBeVisible()
        await expect(name).toBeInViewport({ ratio: 1 })
        expect(await barProblems(page)).toEqual([])
        await name.fill("Ngozi")
        await page.getByRole("button", { name: "send", exact: true }).filter({ visible: true }).click()
        await expect(page.getByText("you’re in, Ngozi").filter({ visible: true }).first()).toBeVisible()
        expect((await mock()).tables.guest_rsvps.map((r: any) => r.first_name)).toEqual(["Ngozi"])
        // Done answering: whatever opened has closed and the bar fits again.
        await expect(page.getByRole("dialog")).toHaveCount(0)
        expect(await barProblems(page)).toEqual([])
      })

      test("a visitor from discover: steal and save fit", async ({ page }) => {
        await seed(OTHER_OWNER)
        await page.goto(`/p/${SLUG}`)
        await expect(bar(page)).toBeVisible()
        await prepare(page)
        expect(await barProblems(page)).toEqual([])
        await expect(page.getByRole("link", { name: /steal this event/ }).filter({ visible: true }).first()).toBeVisible()
        await expect(bar(page).getByRole("button", { name: "save" })).toBeVisible()
      })

      test("the owner: edit and share fit", async ({ page, context, baseURL }) => {
        await seed(USER_ID)
        await signIn(context, baseURL!)
        await page.goto(`/p/${SLUG}`)
        await expect(bar(page)).toBeVisible()
        await page.waitForLoadState("networkidle")
        await prepare(page)
        expect(await barProblems(page)).toEqual([])
        if (!(await bar(page).getByRole("link", { name: /edit event/ }).count())) await bar(page).getByRole("button").last().click()
        await expect(page.getByRole("link", { name: /edit event/ }).filter({ visible: true })).toBeVisible()
      })
    })
  }

  test("on a short screen the bar collapses to one line and still opens the choices", async ({ browser, baseURL }) => {
    await seed(OTHER_OWNER)
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 560 } })
    const page = await context.newPage()
    await page.goto(`/p/${SHARE_LINK}`)
    await expect(bar(page).getByText("are you in?").filter({ visible: true })).toBeVisible()
    await doubleAllText(page)
    expect(await barProblems(page)).toEqual([])
    await bar(page).getByRole("button", { name: "answer" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("made by")).toBeVisible()
    await expect(dialog.getByRole("button", { name: "maybe", exact: true })).toBeVisible()
    // Closing it puts the person back where they were, with the one line.
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(bar(page).getByRole("button", { name: "answer" })).toBeFocused()
    await context.close()
  })
})
