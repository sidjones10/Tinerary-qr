import { mkdirSync } from "node:fs"
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 114: "send to the group chat". One button on home and on every plan
 * the person owns or is on. The tap copies a message and, on a phone, opens
 * the share sheet with it. The person can change the message first.
 */

const TRIP_ID = "14141414-1414-4414-8414-141414141414"
const SLUG = "lake-weekend"
const SHARE = TRIP_ID.replace(/-/g, "")
const OTHER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd"
const TITLE = "Lake Weekend w/ the Girls"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
const HOME_WORDS = "found the thing for planning trips without the group chat dying: tinerary.com"

const homePlan = (over: Record<string, unknown> = {}) => ({
  id: TRIP_ID, slug: SLUG, title: TITLE, kind: "trip", start_date: "2027-03-05", end_date: "2027-03-07", date_tbd: false,
  location: "Austin, TX", share_precise_location: true, is_public: true, is_owner: true, host_name: "Tess", stolen_from_name: null,
  my_answer: null, going_names: ["Ana"], going_count: 1, created_at: "2026-12-01T00:00:00Z", ...over,
})

function seed(ownerId: string, homePlans: unknown[] = []) {
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t" },
        { id: OTHER, name: "DeShawn", username: "deshawn" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: TITLE, kind: "trip", location: "Austin, TX", start_date: "2027-03-05", end_date: "2027-03-07",
          date_tbd: false, user_id: ownerId, is_public: true, show_on_discover: false, share_precise_location: true,
          timezone: "America/Chicago", invitations_enabled: true,
        },
        { id: OTHER, slug: "taco-night", title: "Taco Night", kind: "event", user_id: OTHER, is_public: true, start_date: "2027-04-01", end_date: "2027-04-01" },
      ],
      // Tess said yes for DeShawn's taco night, so its share link is hers to pass on.
      itinerary_invitations: [{ id: "14141414-1414-4414-8414-000000000001", itinerary_id: OTHER, inviter_id: OTHER, invitee_id: USER_ID, status: "accepted" }],
      activities: [
        { id: "efefefef-efef-4fef-8fef-efefefefef10", itinerary_id: TRIP_ID, user_id: ownerId, title: "check in", start_time: "2027-03-05T21:00:00+00:00", order_index: 0, day: 1, location: null, description: null },
      ],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: ownerId === USER_ID ? "Tess" : "DeShawn", avatar_url: null, profile_open: true }],
      home_plans: homePlans,
    },
  )
}

/** A share sheet and a clipboard that remember what they were handed. */
async function device(context: BrowserContext, phone: boolean) {
  await context.addInitScript(
    ({ phone, ua }) => {
      const w = window as any
      w.shared = []
      w.clip = []
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void w.clip.push(t) } })
      Object.defineProperty(navigator, "share", { configurable: true, value: phone ? async (d: unknown) => void w.shared.push(d) : undefined })
      if (phone) Object.defineProperty(navigator, "userAgent", { configurable: true, value: ua })
    },
    { phone, ua: IPHONE },
  )
}
const held = (page: Page) => page.evaluate(() => ({ shared: (window as any).shared, clip: (window as any).clip }))
const taps = async () => (await mock()).log.filter((l) => l.method === "RPC" && l.table === "log_group_chat_tap").map((l) => l.body)

const button = (page: Page) => page.getByRole("button", { name: "send to the group chat" })
const sheet = (page: Page) => page.getByRole("dialog", { name: "send to the group chat" })
const message = (page: Page) => sheet(page).getByRole("textbox", { name: "your message. change anything." })
const isPhone = () => test.info().project.name === "phone"

async function shot(page: Page, name: string) {
  mkdirSync("test-results/story-114", { recursive: true })
  await page.screenshot({ path: `test-results/story-114/${name}-${test.info().project.name}.png` })
}

async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const styles = all.map((el) => getComputedStyle(el)).map((c) => [parseFloat(c.fontSize), c.lineHeight] as const)
    all.forEach((el, i) => {
      const [size, line] = styles[i]
      el.style.setProperty("font-size", `${size * 2}px`, "important")
      if (line.endsWith("px")) el.style.setProperty("line-height", `${parseFloat(line) * 2}px`, "important")
    })
  })
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test("the owner taps it on a plan: copied, the share sheet opens on a phone, and the link opens signed out", async ({ page, context, baseURL, browser }) => {
  await seed(USER_ID)
  await device(context, isPhone())
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  await expect(button(page)).toBeEnabled()
  await expect(button(page)).toHaveCount(1)
  await button(page).scrollIntoViewIfNeeded()
  await shot(page, "plan-owner")
  await button(page).click()

  const words = `ok i made the plan. tap this and say if you're in. no sign-up. ${baseURL}/p/${SHARE}`
  await expect(message(page)).toHaveValue(words)
  await expect(sheet(page).getByText("copied. paste it in the chat.")).toBeVisible()
  expect(await held(page)).toEqual({ clip: [words], shared: isPhone() ? [{ text: words }] : [] })
  await shot(page, "plan-owner-sheet")
  await expect.poll(taps).toMatchObject([{ p_surface: "plan page", p_itinerary_id: TRIP_ID }])

  // The link in the message opens the plan for someone signed out, who is asked.
  const friend = await browser.newContext({ baseURL, viewport: page.viewportSize()! })
  const theirs = await friend.newPage()
  await theirs.goto(words.split(" ").pop()!)
  await expect(theirs.getByRole("heading", { name: TITLE })).toBeVisible()
  await expect(theirs.getByRole("button", { name: "i’m in", exact: true }).filter({ visible: true })).toBeVisible()
  await friend.close()
})

test("the message can be changed before it goes, exactly as typed", async ({ page, context, baseURL }) => {
  await seed(USER_ID)
  await device(context, isPhone())
  await signIn(context, baseURL!)
  await page.goto(`/p/${SLUG}`)
  await button(page).click()
  const mine = `LAKE!! who's driving? ${baseURL}/p/${SHARE}`
  await message(page).fill(mine)
  await expect(sheet(page).getByText("copied. paste it in the chat.")).toHaveCount(0)
  expect(await message(page).evaluate((el) => getComputedStyle(el).textTransform)).toBe("none")
  await sheet(page).getByRole("button", { name: "copy message" }).click()
  await expect(sheet(page).getByRole("button", { name: "copied" })).toBeVisible()
  expect((await held(page)).clip.at(-1)).toBe(mine)
  if (isPhone()) {
    await sheet(page).getByRole("button", { name: "share" }).click()
    expect((await held(page)).shared.at(-1)).toEqual({ text: mine })
  }
  // One tap on the button is one count, however often they copy.
  expect(await taps()).toHaveLength(1)
})

test("a guest signed out passes the plan on in a guest's words, and a stranger has no button", async ({ page, context, baseURL }) => {
  await seed(OTHER)
  await device(context, isPhone())
  await page.goto(`/p/${SHARE}`)
  await expect(button(page)).toBeEnabled()
  await button(page).scrollIntoViewIfNeeded()
  await shot(page, "plan-guest")
  await button(page).click()
  const words = `this is the plan. say if you're in. ${baseURL}/p/${SHARE}`
  await expect(message(page)).toHaveValue(words)
  expect((await held(page)).clip).toEqual([words])

  await page.evaluate(() => localStorage.clear())
  await page.goto(`/p/${SLUG}`)
  await expect(page.getByRole("link", { name: /steal this trip/ }).filter({ visible: true }).first()).toBeVisible()
  await expect(button(page)).toHaveCount(0)
})

test("home: sends what is next, another plan, or just tinerary", async ({ page, context, baseURL }) => {
  const invited = homePlan({ id: OTHER, slug: "taco-night", title: "Taco Night", kind: "event", start_date: "2027-04-01", end_date: "2027-04-01", is_owner: false, my_answer: "going", host_name: "DeShawn" })
  await seed(USER_ID, [homePlan(), invited])
  await device(context, isPhone())
  await signIn(context, baseURL!)
  await page.goto("/")
  await expect(button(page)).toBeEnabled()
  await expect(button(page)).toHaveCount(1)
  await shot(page, "home")
  await button(page).click()
  const which = sheet(page).getByRole("combobox", { name: "which plan?" })
  await expect(which.locator("option")).toHaveText([TITLE, "Taco Night", "no plan, just tinerary"])
  await expect(message(page)).toHaveValue(`ok i made the plan. tap this and say if you're in. no sign-up. ${baseURL}/p/${SHARE}`)
  // There is a choice to make first, so the phone's sheet waits for "share".
  expect((await held(page)).shared).toEqual([])
  await shot(page, "home-sheet")

  await which.selectOption({ label: "Taco Night" })
  await expect(message(page)).toHaveValue(`this is the plan. say if you're in. ${baseURL}/p/${OTHER.replace(/-/g, "")}`)
  await which.selectOption({ label: "no plan, just tinerary" })
  await expect(message(page)).toHaveValue(HOME_WORDS)
  await sheet(page).getByRole("button", { name: "copy message" }).click()
  expect((await held(page)).clip.at(-1)).toBe(HOME_WORDS)
  await shot(page, "home-sheet-no-plan")
  await expect.poll(taps).toMatchObject([{ p_surface: "home", p_itinerary_id: TRIP_ID }])
})

test("home with nothing planned: one tap sends the tinerary message", async ({ page, context, baseURL }) => {
  await seed(USER_ID, [])
  await device(context, isPhone())
  await signIn(context, baseURL!)
  await page.goto("/")
  await button(page).click()
  await expect(message(page)).toHaveValue(HOME_WORDS)
  await expect(sheet(page).getByRole("combobox")).toHaveCount(0)
  expect(await held(page)).toEqual({ clip: [HOME_WORDS], shared: isPhone() ? [{ text: HOME_WORDS }] : [] })
  await expect.poll(taps).toMatchObject([{ p_surface: "home", p_itinerary_id: null }])
})

test("fits at the largest text, on home, on a plan and in the sheet", async ({ page, context, baseURL }) => {
  await seed(USER_ID, [homePlan()])
  await device(context, isPhone())
  await signIn(context, baseURL!)
  for (const path of ["/", `/p/${SLUG}`]) {
    await page.goto(path)
    await expect(button(page)).toBeEnabled()
    await largestText(page)
    await button(page).scrollIntoViewIfNeeded()
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await shot(page, `largest-${path === "/" ? "home" : "plan"}`)
    await button(page).click()
    await expect(message(page)).toBeVisible()
    await largestText(page)
    expect(await sheet(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await sheet(page).getByRole("button", { name: /copied|copy message/ }).scrollIntoViewIfNeeded()
    await expect(sheet(page).getByRole("button", { name: /copied|copy message/ })).toBeInViewport()
    await shot(page, `largest-${path === "/" ? "home" : "plan"}-sheet`)
  }
})
