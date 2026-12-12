import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, savedDraft, signIn, throttle } from "./helpers"

/**
 * Story 51: typing never loses what the user typed.
 * Each test runs at 375px and on desktop (see playwright.config.ts).
 */

const TWO_HUNDRED = Array.from({ length: 200 }, (_, i) => "Bring cash. Meet by 7, ok? "[i % 27]).join("")

async function openNote(page: Page): Promise<void> {
  await page.goto("/start/plan?type=trip")
  await page.getByRole("button", { name: /add a stop/ }).first().click()
  await page.keyboard.type("dinner")
  await page.getByRole("button", { name: /details for/ }).click()
  await page.getByRole("textbox", { name: "note", exact: true }).click()
}

/** Type a date the way a keyboard user does: tab into the field, then month, day, year. */
async function typeDate(page: Page, field: string, digits: string): Promise<void> {
  // Leave first, so coming back starts at the month even when this field was the last one typed in.
  await page.locator("#plan-title").focus()
  await page.locator(field).focus()
  await page.keyboard.type(digits, { delay: 40 })
}

const savedNote = async () => (await savedDraft())?.content?.plan?.days?.[0]?.stops?.[0]?.note ?? null

async function reopenNote(page: Page): Promise<string> {
  await page.reload()
  await page.getByRole("button", { name: /details for/ }).click()
  return page.getByRole("textbox", { name: "note", exact: true }).inputValue()
}

test.describe("signed in, autosave on, slow connection", () => {
  test.beforeEach(async ({ context, baseURL, page }) => {
    await resetMock(600)
    await signIn(context, baseURL!)
    await page.goto("/start")
    await throttle(page)
  })

  test("200 characters typed quickly are all saved", async ({ page }) => {
    await openNote(page)
    await page.keyboard.type(TWO_HUNDRED, { delay: 8 })
    await expect(page.getByRole("textbox", { name: "note", exact: true })).toHaveValue(TWO_HUNDRED)
    await expect.poll(savedNote, { timeout: 30_000 }).toBe(TWO_HUNDRED)
    expect(await reopenNote(page)).toBe(TWO_HUNDRED)
  })

  test("200 characters typed across several autosaves are all saved, in the field and on the server", async ({ page }) => {
    await openNote(page)
    // Bursts with pauses, so saves start and come back while typing goes on.
    for (let at = 0; at < TWO_HUNDRED.length; at += 25) {
      await page.keyboard.type(TWO_HUNDRED.slice(at, at + 25), { delay: 8 })
      await page.waitForTimeout(at % 50 === 0 ? 1300 : 400)
    }
    await expect(page.getByRole("textbox", { name: "note", exact: true })).toHaveValue(TWO_HUNDRED)
    await expect.poll(savedNote, { timeout: 30_000 }).toBe(TWO_HUNDRED)
  })

  test("an edit made just before leaving is saved: “Bring cash.” does not come back as “Bring csh”", async ({ page }) => {
    await openNote(page)
    await page.keyboard.type("Bring csh")
    await expect.poll(savedNote, { timeout: 30_000 }).toBe("Bring csh")
    await page.keyboard.press("ArrowLeft")
    await page.keyboard.press("ArrowLeft")
    await page.keyboard.type("a")
    await page.keyboard.press("End")
    await page.keyboard.type(".")
    // Straight away, before the autosave's quiet period is over.
    expect(await reopenNote(page)).toBe("Bring cash.")
    await expect.poll(savedNote, { timeout: 30_000 }).toBe("Bring cash.")
  })

  test("leaving while a slow save is in flight keeps the newer typing", async ({ page }) => {
    await mock({ delayMs: 3000 })
    await openNote(page)
    await page.keyboard.type("Bring cash")
    // Long enough for the save of “Bring cash” to be on its way, not long enough for it to land.
    await page.waitForTimeout(1500)
    await page.keyboard.type(" and a jacket.")
    expect(await reopenNote(page)).toBe("Bring cash and a jacket.")
    await expect.poll(savedNote, { timeout: 30_000 }).toBe("Bring cash and a jacket.")
    // And the older save, landing late, does not write over it or leave a second draft behind.
    await page.waitForTimeout(4000)
    expect(await savedNote()).toBe("Bring cash and a jacket.")
    expect((await mock()).tables.drafts).toHaveLength(1)
  })

  test("start then end typed by keyboard both persist after reload", async ({ page }) => {
    await page.goto("/start/plan?type=trip")
    await typeDate(page, "#plan-date", "03052027")
    await typeDate(page, "#plan-end", "03082027")
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-08")
    await page.reload()
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-08")
    await expect.poll(async () => (await savedDraft())?.start_date ?? null, { timeout: 30_000 }).toBe("2027-03-05")
    expect((await savedDraft())?.end_date).toBe("2027-03-08")
  })
})

test.describe("dates, signed out", () => {
  test.beforeEach(async ({ page }) => {
    await resetMock()
    await page.goto("/start/plan?type=trip")
  })

  test("start then end typed by keyboard both persist after reload", async ({ page }) => {
    await typeDate(page, "#plan-date", "03052027")
    await typeDate(page, "#plan-end", "03082027")
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-08")
    await page.reload()
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-08")
  })

  test("end typed first is kept when the start is typed after it", async ({ page }) => {
    await typeDate(page, "#plan-end", "03082027")
    await expect(page.locator("#plan-date")).toHaveValue("")
    await typeDate(page, "#plan-date", "03052027")
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-08")
    await expect(page.getByText("day 4", { exact: true })).toBeVisible()
  })

  test("retyping one date leaves the other alone", async ({ page }) => {
    await typeDate(page, "#plan-date", "03052027")
    await typeDate(page, "#plan-end", "03082027")
    // Retype the whole end date: every digit passes through half-typed values.
    await typeDate(page, "#plan-end", "03092027")
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-09")
    await typeDate(page, "#plan-date", "03062027")
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-06")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-09")
  })

  test("an end before the start keeps both dates and says so", async ({ page }) => {
    await typeDate(page, "#plan-date", "03052027")
    await typeDate(page, "#plan-end", "03012027")
    await page.locator("#plan-title").click()
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-01")
    await expect(page.getByText("the end date can’t be before the start date.")).toBeVisible()
    await page.reload()
    await expect(page.locator("#plan-date")).toHaveValue("2027-03-05")
    await expect(page.locator("#plan-end")).toHaveValue("2027-03-01")
    await expect(page.getByText("the end date can’t be before the start date.")).toBeVisible()
  })

  test("a note typed signed out is still there after reload", async ({ page }) => {
    await page.getByRole("button", { name: /add a stop/ }).first().click()
    await page.keyboard.type("dinner")
    await page.getByRole("button", { name: /details for/ }).click()
    await page.getByRole("textbox", { name: "note", exact: true }).click()
    await page.keyboard.type(TWO_HUNDRED, { delay: 8 })
    expect(await reopenNote(page)).toBe(TWO_HUNDRED)
  })
})
