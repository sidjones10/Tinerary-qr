import { expect, test, type Page } from "@playwright/test"
import { USER_ID, mock, resetMock, signIn } from "./helpers"

/**
 * Story 36: one delete, under account, that says what the code does. Checked
 * at 375px and desktop (the two projects) and with all text at twice its size.
 */

const SCHEDULED = "2027-01-10T15:00:00.000Z"

async function doubleAllText(page: Page) {
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("body *")]
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function rpcCalls(name: string) {
  const { log } = await mock()
  return log.filter((entry) => entry.method === "RPC" && entry.table === name)
}

test("privacy has download your data and no delete", async ({ page, context, baseURL }) => {
  await resetMock()
  await signIn(context, baseURL!)
  await page.goto("/settings?section=privacy")
  await expect(page.getByRole("button", { name: /download data/i })).toBeVisible()
  await expect(page.getByRole("button", { name: /delete/i })).toHaveCount(0)
})

test("account asks for the username, then schedules the deletion on the server", async ({ page, context, baseURL }, info) => {
  await resetMock(0, {
    my_profile: [
      { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", tos_accepted_at: "2026-01-01", privacy_policy_accepted_at: "2026-01-01", date_of_birth: "1999-01-01", account_type: "standard" },
    ],
  }, { request_account_deletion: SCHEDULED })
  await signIn(context, baseURL!)
  await page.goto("/settings?section=account")

  await page.getByRole("button", { name: "delete my account" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("delete your account?")
  await expect(dialog).toContainText("30 days from today")
  await expect(dialog).toContainText('press "keep my account" to stop it. signing in alone won\'t stop it.')
  await expect(dialog).toContainText("we'll email you 7 days before.")
  await expect(dialog).not.toContainText(/cannot be undone/i)
  await expect(dialog.getByText("type tess_t to confirm")).toBeVisible()

  const go = dialog.getByRole("button", { name: "delete my account" })
  await expect(go).toBeDisabled()
  await dialog.getByLabel("type tess_t to confirm").fill("tess")
  await expect(go).toBeDisabled()
  await dialog.getByLabel("type tess_t to confirm").fill("tess_t")
  await expect(go).toBeEnabled()

  await doubleAllText(page)
  await page.screenshot({ path: `test-results/delete-account-dialog-${info.project.name}-largest.png` })
  // Both buttons stay on screen and tappable at the largest text.
  await go.scrollIntoViewIfNeeded()
  await expect(go).toBeInViewport()

  await go.click()
  await expect(page.getByRole("dialog")).toContainText("your account will be deleted on sunday, january 10, 2027.")
  await expect(page.getByRole("dialog")).toContainText('to stop it, sign in and press "keep my account".')
  await page.getByRole("dialog").getByRole("button", { name: "ok" }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await rpcCalls("request_account_deletion")).toHaveLength(1)
  // No deletion dates were written from the browser.
  const { log } = await mock()
  expect(log.filter((e) => e.table === "profiles" && e.body && "deletion_scheduled_for" in e.body)).toHaveLength(0)
})

test("while deletion is pending, the signed-in person sees when and can keep the account", async ({ page, context, baseURL }, info) => {
  await resetMock(0, {
    my_profile: [
      { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", tos_accepted_at: "2026-01-01", privacy_policy_accepted_at: "2026-01-01", date_of_birth: "1999-01-01", account_type: "standard", account_deleted_at: "2026-12-11T15:00:00.000Z", deletion_scheduled_for: SCHEDULED },
    ],
  }, { keep_my_account: true })
  await signIn(context, baseURL!)
  await page.goto("/settings?section=account")

  const notice = page.getByRole("status").filter({ hasText: "your account will be deleted on" }).first()
  await expect(notice).toContainText("january 10, 2027")
  await expect(page.getByRole("button", { name: "delete my account" })).toHaveCount(0)

  await doubleAllText(page)
  await page.screenshot({ path: `test-results/keep-account-${info.project.name}-largest.png` })

  await notice.getByRole("button", { name: "keep my account" }).click()
  await expect(page.getByText("your account is staying. nothing will be deleted.").first()).toBeVisible()
  await expect(page.getByText("your account will be deleted on")).toHaveCount(0)
  expect(await rpcCalls("keep_my_account")).toHaveLength(1)
  await expect(page.getByRole("button", { name: "delete my account" })).toBeVisible()
})

test("logged out, nothing about deletion shows", async ({ page }) => {
  await resetMock()
  await page.goto("/")
  await expect(page.getByText("your account will be deleted on")).toHaveCount(0)
})
