import { mkdirSync } from "node:fs"
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * A stolen copy starts closed: only its owner can open it, so its share link
 * was a dead page for everyone it was sent to. Every place that hands out the
 * link now asks the owner first.
 */

const TRIP_ID = "15151515-1515-4515-8515-151515151515"
const SLUG = "stolen-lake-weekend"
const SHARE = TRIP_ID.replace(/-/g, "")
const TITLE = "Lake Weekend"
const LINE = "only you can open this one so far."
const YES = "yes, let my link open it"

function seed(over: Record<string, unknown> = {}) {
  return resetMock(
    0,
    {
      profiles: [{ id: USER_ID, name: "Tess", username: "tess_t" }],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: TITLE, kind: "trip", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-07",
          // Some copies from before carry the discover mark although nobody could open them.
          date_tbd: false, user_id: USER_ID, is_public: false, show_on_discover: true, share_precise_location: true,
          timezone: "America/Chicago", invitations_enabled: true, ...over,
        },
      ],
      activities: [
        { id: "efefefef-efef-4fef-8fef-efefefefef15", itinerary_id: TRIP_ID, user_id: USER_ID, title: "check in", start_time: "2027-03-05T21:00:00+00:00", order_index: 0, day: 1, location: null, description: null },
      ],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "Tess", avatar_url: null, profile_open: true }],
      home_plans: [
        {
          id: TRIP_ID, slug: SLUG, title: TITLE, kind: "trip", start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false, location: "Austin, TX",
          share_precise_location: true, is_public: false, is_owner: true, host_name: "Tess", stolen_from_name: "DeShawn", my_answer: null,
          going_names: [], going_count: 0, created_at: "2026-12-01T00:00:00Z",
        },
      ],
    },
  )
}

async function start(page: Page, context: BrowserContext, baseURL: string, path: string, over = {}) {
  await seed(over)
  await context.addInitScript(() => {
    const w = window as any
    w.clip = []
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void w.clip.push(t) } })
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined })
  })
  await signIn(context, baseURL)
  await page.goto(path)
}
const clip = (page: Page) => page.evaluate(() => (window as any).clip as string[])
const plan = async () => (await mock()).tables.itineraries[0]
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name })
const visible = (page: Page, name: string) => page.getByRole("button", { name }).filter({ visible: true }).first()

async function shot(page: Page, name: string) {
  mkdirSync("test-results/open-by-link", { recursive: true })
  await page.screenshot({ path: `test-results/open-by-link/${name}-${test.info().project.name}.png` })
}

test("add people asks first, then shows the link, and the plan stays off discover", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/p/${SLUG}`)
  await visible(page, "add people").click()
  const sheet = dialog(page, "add people")
  await expect(sheet.getByText(LINE)).toBeVisible()
  await expect(sheet.getByText(`/p/${SHARE}`)).toHaveCount(0)
  await expect(sheet.getByRole("button", { name: "copy link" })).toHaveCount(0)
  await shot(page, "add-people")

  // Closing it is a no.
  await sheet.getByRole("button", { name: "close" }).click()
  expect(await plan()).toMatchObject({ is_public: false, show_on_discover: true })

  await visible(page, "add people").click()
  await sheet.getByRole("button", { name: YES }).click()
  await expect(sheet.getByText(`/p/${SHARE}`)).toBeVisible()
  expect(await plan()).toMatchObject({ is_public: true, show_on_discover: false })
  await sheet.getByRole("button", { name: "close" }).click()

  // The other share button on the page doesn't ask again.
  await page.getByRole("button", { name: "send to the group chat" }).click()
  await expect(dialog(page, "send to the group chat").getByRole("textbox")).toHaveValue(new RegExp(`/p/${SHARE}$`))
})

test("send to the group chat copies nothing until the owner says yes", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/p/${SLUG}`)
  await page.getByRole("button", { name: "send to the group chat" }).click()
  const sheet = dialog(page, "send to the group chat")
  await expect(sheet.getByText(LINE)).toBeVisible()
  await expect(sheet.getByRole("textbox")).toHaveCount(0)
  expect(await clip(page)).toEqual([])
  await shot(page, "group-chat")
  await sheet.getByRole("button", { name: YES }).click()
  await sheet.getByRole("button", { name: "copy message" }).click()
  expect((await clip(page)).at(-1)).toContain(`/p/${SHARE}`)
})

test("home: copy link asks first, and the same sheet then has the link", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, "/")
  await visible(page, "copy link").click()
  const sheet = dialog(page, "add people")
  await expect(sheet.getByText(LINE)).toBeVisible()
  await shot(page, "home")
  await sheet.getByRole("button", { name: YES }).click()
  await sheet.getByRole("button", { name: "copy link" }).click()
  expect((await clip(page)).at(-1)).toContain(`/p/${SHARE}`)
  await sheet.getByRole("button", { name: "close" }).click()

  await page.getByRole("button", { name: "send to the group chat" }).click()
  await expect(dialog(page, "send to the group chat").getByRole("textbox")).toHaveValue(new RegExp(`/p/${SHARE}$`))
})

test("print cards ask before a code that opens nothing is printed", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/itinerary/${TRIP_ID}/print`)
  await expect(page.getByText(LINE)).toBeVisible()
  await shot(page, "print")
  await page.getByRole("button", { name: YES }).click()
  await expect(page.getByText(LINE)).toHaveCount(0)
  expect(await plan()).toMatchObject({ is_public: true, show_on_discover: false })
})

test("when it doesn't save, it says so and hands out no link", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/p/${SLUG}`)
  await visible(page, "add people").click()
  await page.route(/rest\/v1\/itineraries/, (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 500, body: "{}" }) : route.continue()))
  const sheet = dialog(page, "add people")
  await sheet.getByRole("button", { name: YES }).click()
  await expect(sheet.getByText("that didn’t save. nothing changed. try again.")).toBeVisible()
  await expect(sheet.getByRole("button", { name: "copy link" })).toHaveCount(0)
  expect(await plan()).toMatchObject({ is_public: false })
})

test("a plan that already opens by link is never asked about", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/p/${SLUG}`, { is_public: true, show_on_discover: false })
  await visible(page, "add people").click()
  await expect(dialog(page, "add people").getByText(`/p/${SHARE}`)).toBeVisible()
  await expect(page.getByText(LINE)).toHaveCount(0)
})

test("the question fits at the largest text", async ({ page, context, baseURL }) => {
  await start(page, context, baseURL!, `/p/${SLUG}`)
  await visible(page, "add people").click()
  const sheet = dialog(page, "add people")
  await expect(sheet.getByText(LINE)).toBeVisible()
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("[role=dialog], [role=dialog] *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      const [size, line] = styles[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
  expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  await sheet.getByRole("button", { name: YES }).scrollIntoViewIfNeeded()
  await expect(sheet.getByRole("button", { name: YES })).toBeInViewport()
  await shot(page, "largest")
})
