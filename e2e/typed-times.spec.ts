import { expect, test, type Page } from "@playwright/test"
import { resetMock, savedDraft, signIn, USER_ID } from "./helpers"

/**
 * Story 71: times that were typed get saved.
 *
 * A time is typed into a plain box that is wide enough to show it, at any
 * text size. Common forms are understood; anything else stays in the box with
 * a line saying so, and the plan can't go out with that stop's time lost.
 * Each test runs at 375px and on desktop (see playwright.config.ts).
 */

const timeBox = (page: Page) => page.getByLabel("time", { exact: true })

async function stopWithDetails(page: Page, name = "dinner"): Promise<void> {
  await page.goto("/start/plan?type=event")
  await page.locator("#plan-title").fill("sam's birthday")
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type(name)
  await page.getByRole("button", { name: /details for/ }).click()
}

/** The way the browser's largest text setting looks: everything twice the size. */
async function largestText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? "signed in" : "signed out", () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await resetMock()
      if (signedIn) await signIn(context, baseURL!)
    })

    for (const [typed, shown] of [
      ["730 pm", "7:30 pm"],
      ["7pm", "7:00 pm"],
      ["19:30", "7:30 pm"],
      ["7:30", "7:30 am"],
      ["7", "7:00 am"],
    ]) {
      test(`"${typed}" is kept and reads ${shown}`, async ({ page }) => {
        await stopWithDetails(page)
        await timeBox(page).click()
        await page.keyboard.type(typed, { delay: 30 })
        await expect(timeBox(page)).toHaveValue(typed)
        await page.locator("#plan-title").focus()
        await expect(timeBox(page)).toHaveValue(shown)

        // Collapsed, the stop shows its time beside its name.
        await page.getByRole("button", { name: /close stop 1/ }).click()
        await expect(page.getByTestId("stop-time-shown")).toHaveText(shown)

        // Still there after a reload.
        await page.reload()
        await expect(page.getByTestId("stop-time-shown")).toHaveText(shown)
        if (signedIn) {
          await expect.poll(async () => (await savedDraft())?.content?.plan?.days?.[0]?.stops?.[0]?.time ?? null, { timeout: 15_000 }).toMatch(/^\d{2}:\d{2}$/)
        }
      })
    }

    test("a time that can't be read stays in the box, is called out, and holds the send", async ({ page }) => {
      await stopWithDetails(page)
      await timeBox(page).click()
      await page.keyboard.type("7ish", { delay: 30 })
      await page.locator("#plan-title").focus()
      await expect(timeBox(page)).toHaveValue("7ish")
      await expect(page.getByText("can’t read that as a time. try 7pm or 19:30.")).toBeVisible()
      await expect(page.getByText("“7ish” isn’t a time we can read, like 7:30 pm. fix it to send it.").first()).toBeVisible()
      await expect(page.getByRole("button", { name: "send the link" })).toBeDisabled()

      await page.getByRole("button", { name: /close stop 1/ }).click()
      await expect(page.getByTestId("stop-time-shown")).toHaveText("check the time")

      // Fixed, it reads and sending is back.
      await page.getByRole("button", { name: /details for stop 1/ }).click()
      await timeBox(page).fill("7 pm")
      await page.locator("#plan-title").focus()
      await expect(timeBox(page)).toHaveValue("7:00 pm")
      await expect(page.getByRole("button", { name: "send the link" })).toBeEnabled()
    })

    test("at the largest text size the whole time is visible in the box", async ({ page }) => {
      await stopWithDetails(page)
      await timeBox(page).fill("12:30 pm")
      await page.locator("#plan-title").focus()
      await largestText(page)
      await expect(timeBox(page)).toHaveValue("12:30 pm")
      const fits = await timeBox(page).evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)
      expect(fits).toBe(true)
      // Inside the screen, too.
      const box = await timeBox(page).boundingBox()
      const width = page.viewportSize()!.width
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    })

    test("deleting a stop says so and can be undone for 10 seconds", async ({ page }) => {
      await stopWithDetails(page, "dinner")
      await timeBox(page).fill("8pm")
      await page.getByRole("button", { name: "delete stop 1" }).click()
      const notice = page.getByRole("status").filter({ hasText: "stop deleted." })
      await expect(notice).toBeVisible()
      await notice.getByRole("button", { name: "undo" }).click()
      await expect(page.getByLabel("stop 1 name")).toHaveValue("dinner")
      await expect(notice).toHaveCount(0)

      // Back as it was: details still open, time still there.
      await expect(timeBox(page)).toHaveValue("8:00 pm")
      await page.getByRole("button", { name: "delete stop 1" }).click()
      await expect(notice).toBeVisible()
      await page.waitForTimeout(9_000)
      await expect(notice).toBeVisible()
      await expect(notice).toHaveCount(0, { timeout: 3_000 })
      await expect(page.getByLabel("stop 1 name")).toHaveCount(0)
    })
  })
}

test.describe("editing a made event", () => {
  const TRIP_ID = "55555555-5555-4555-8555-555555555555"
  test.beforeEach(async ({ context, baseURL }) => {
    await resetMock(0, {
      itineraries: [
        {
          id: TRIP_ID,
          slug: "birthday-dinner-zz99",
          title: "birthday dinner",
          kind: "event",
          location: "Austin, TX",
          start_date: "2027-03-05",
          end_date: "2027-03-05",
          date_tbd: false,
          user_id: USER_ID,
          is_public: false,
          timezone: "America/Chicago",
        },
      ],
      activities: [
        // 7:30 pm in Chicago (UTC-6 in early March).
        { id: "66666666-6666-4666-8666-666666666661", itinerary_id: TRIP_ID, user_id: USER_ID, title: "dinner", start_time: "2027-03-06T01:30:00+00:00", order_index: 0, day: null, location: null, description: null },
      ],
    })
    await signIn(context, baseURL!)
  })

  test("the collapsed stop shows its time, and the box reads it", async ({ page }) => {
    await page.goto(`/start/plan?edit=${TRIP_ID}`)
    await expect(page.getByLabel("stop 1 name")).toHaveValue("dinner")
    await expect(page.getByTestId("stop-time-shown")).toHaveText("7:30 pm")
    await page.getByRole("button", { name: /details for stop 1/ }).click()
    await expect(timeBox(page)).toHaveValue("7:30 pm")
    await timeBox(page).fill("9pm")
    await page.locator("#plan-title").focus()
    await expect(timeBox(page)).toHaveValue("9:00 pm")
    await expect(page.getByRole("button", { name: /save/ }).first()).toBeEnabled()
  })
})
