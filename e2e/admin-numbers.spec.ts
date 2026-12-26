import { expect, test } from "@playwright/test"
import { USER_ID, resetMock, signIn } from "./helpers"

/**
 * Story 80: the admin numbers agree. The stand-in returns the database's
 * answers (admin_metrics, admin_weekly_report…) as production would; these
 * tests check the pages show them, with their definitions, at phone and
 * desktop widths and at the largest text size.
 */

const metric = (rows: Record<string, number>) => Object.entries(rows).map(([m, value]) => ({ metric: m, value }))

const PERIOD = metric({
  signups: 4,
  people_made_plan: 3,
  links_shared: 9,
  shared_link_opens: 12,
  guest_answers: 5,
  steals: 2,
  public_plans_added: 1,
  people_total: 27,
  plans_total: 34,
  public_plans_total: 17,
})

const week = (start: string, values: Record<string, number>) =>
  Object.entries(values).map(([m, value]) => ({ week_start: start, metric: m, value }))

const WEEKLY = [
  ...week("2026-12-07", { signups: 1, links_shared: 2 }),
  ...week("2026-11-30", { signups: 6, people_made_plan: 3, links_shared: 8, shared_link_opens: 11, guest_answers: 4, steals: 1, public_plans_added: 2 }),
  ...week("2026-11-23", { signups: 2, people_made_plan: 1, links_shared: 3, shared_link_opens: 5, guest_answers: 4, steals: 0, public_plans_added: 1 }),
]

const QA = "00000000-0000-4000-8000-000000000003"

async function seedAdmin() {
  await resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com", is_admin: true, role: "admin", created_at: "2026-01-01T00:00:00Z" },
        { id: QA, name: "qa", username: "qa_dani", email: "qa-test-dani@tinerary.invalid", created_at: "2026-11-30T00:00:00Z" },
      ],
      itineraries: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          user_id: QA,
          title: "qa plan",
          location: "austin",
          is_public: true,
          created_at: "2026-12-01T00:00:00Z",
          profiles: { name: "qa", username: "qa_dani", email: "qa-test-dani@tinerary.invalid" },
          // As production embeds it: one object, not a list.
          itinerary_metrics: { view_count: 41, save_count: 2, like_count: 3, share_count: 5 },
        },
      ],
      saved_itineraries: [],
      email_logs: [
        { id: "e1", user_id: USER_ID, recipient_email: "tester@example.com", email_type: "welcome", subject: "hi", status: "delivered", delivered_at: "2026-12-10T00:00:00Z", created_at: "2026-12-10T00:00:00Z" },
        { id: "e2", user_id: null, recipient_email: "friend@example.com", email_type: "event_invite", subject: "hi", status: "sent", created_at: "2026-12-10T00:00:00Z" },
        {
          id: "e3",
          user_id: null,
          recipient_email: "gone@example.com",
          email_type: "event_invite",
          subject: "hi",
          status: "delayed",
          bounced_at: "2026-12-09T00:00:00Z",
          error_message: JSON.stringify({ bounce: { type: "Permanent", subType: "General", diagnosticCode: ["550 5.1.1 user unknown"] } }),
          created_at: "2026-12-09T00:00:00Z",
        },
      ],
      admin_email_logs: [
        { id: "e1", user_id: USER_ID, recipient_email: "t•••@example.com", email_type: "welcome", subject: "hi", status: "delivered", delivered_at: "2026-12-10T00:00:00Z", created_at: "2026-12-10T00:00:00Z" },
        { id: "e2", user_id: null, recipient_email: "f•••@example.com", email_type: "event_invite", subject: "hi", status: "sent", created_at: "2026-12-10T00:00:00Z" },
        {
          id: "e3",
          user_id: null,
          recipient_email: "g•••@example.com",
          email_type: "event_invite",
          subject: "hi",
          status: "delayed",
          bounced_at: "2026-12-09T00:00:00Z",
          created_at: "2026-12-09T00:00:00Z",
        },
        // story 50: held back by the suppression list, never sent
        { id: "e4", user_id: null, recipient_email: "g•••@example.com", email_type: "new_like", subject: "hi", status: "suppressed", created_at: "2026-12-10T00:00:00Z" },
      ],
      admin_email_suppressions: [{ email: "g•••@example.com", reason: "hard_bounce", created_at: "2026-12-09T00:00:00Z" }],
    },
    {
      admin_metrics: PERIOD,
      admin_weekly_report: WEEKLY,
      admin_excluded_accounts: [
        { user_id: USER_ID, name: "Tess", username: "tess_t", reason: "staff" },
        { user_id: QA, name: "qa", username: "qa_dani", reason: "test" },
      ],
      admin_people_plan_counts: [{ user_id: QA, plans: 6, public_plans: 0, is_excluded: true }],
      growth_by_trip: [],
    },
  )
}

test.beforeEach(async ({ context, baseURL }) => {
  await seedAdmin()
  await signIn(context, baseURL!)
})

test("the dashboard shows the defined figures, each with its definition, and the filter is sent", async ({ page }) => {
  const asked: string[] = []
  page.on("request", (r) => {
    if (r.url().includes("/api/admin/stats")) asked.push(r.url())
  })
  await page.goto("/admin")
  const tile = page.locator('[data-metric="shared_link_opens"]').first()
  await expect(tile).toContainText("12")
  await expect(tile).toContainText("shared links opened by someone logged out")
  await expect(tile).toContainText("its share link")
  await expect(page.locator('[data-metric="plans_total"]')).toContainText("34")

  await page.getByRole("button", { name: "7 days" }).click()
  await expect.poll(() => asked.some((u) => u.includes("timeRange=7d"))).toBe(true)

  await page.getByRole("switch", { name: /count test and staff accounts/ }).click()
  await expect(page).toHaveURL(/include=all/)
  await expect.poll(() => asked.some((u) => u.includes("include=all"))).toBe(true)
})

test("the trips page reads the stats Supabase embeds as one object", async ({ page }) => {
  await page.goto("/admin/itineraries")
  const row = page.getByRole("row", { name: /qa plan/ })
  await expect(row).toContainText("41")
  await expect(row).toContainText("5")
})

test("the weekly report puts last week beside the week before", async ({ page }, info) => {
  await page.goto("/admin/weekly-report")
  await expect(page.getByRole("columnheader", { name: /last week/ })).toContainText("mon nov 30 – sun dec 6")
  await expect(page.getByRole("columnheader", { name: /week before/ })).toContainText("mon nov 23 – sun nov 29")
  const signups = page.locator('tr[data-metric="signups"]')
  await expect(signups.locator("td").nth(0)).toHaveText("6")
  await expect(signups.locator("td").nth(1)).toHaveText("2")
  await expect(signups.locator("td").nth(2)).toHaveText("+4")
  await expect(page.locator('tr[data-metric="guest_answers"] td').nth(2)).toHaveText("same")
  // Story 101: discover's standard and full-screen views, side by side.
  await expect(page.getByRole("heading", { name: "discover: standard and full screen" })).toBeVisible()
  await expect(page.locator('tr[data-metric="discover_seen"] th')).toContainText("plans seen")
  // Story 119.
  await expect(page.locator('tr[data-metric="discover_steals_per_visit"] th')).toContainText("steals per discover visit")
  await expect(page.locator('tr[data-metric="discover_visits_entered_full"] th')).toContainText("visits that entered full screen")
  await expect(page.getByRole("heading", { name: "left out of the numbers" })).toBeVisible()
  await expect(page.getByText("@qa_dani")).toBeVisible()

  // Largest text: nothing spills sideways outside the table's own scroller.
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `/tmp/shots/weekly-report-${info.project.name}.png`, fullPage: true })
})

test("the email page counts by type from the timestamps and names bounces plainly", async ({ page }, info) => {
  await page.goto("/admin/communications?include=all")
  const table = page.getByRole("region", { name: "email by type" }).or(page.locator("section[aria-labelledby=email-numbers]"))
  const every = table.getByRole("row", { name: /every email/ })
  // 3 sent: 1 delivered, 1 with no report, 1 bounced (status said "delayed").
  await expect(every.locator("td").nth(0)).toHaveText("3")
  await expect(every.locator("td").nth(1)).toContainText("1")
  // columns: sent, delivered, no report, opened, clicked, bounced, spam, not sent, held back
  await expect(every.locator("td").nth(5)).toContainText("1")
  await expect(table.getByRole("columnheader", { name: "clicked" })).toBeVisible()
  await expect(table.getByRole("columnheader", { name: "held back" })).toBeVisible()
  await expect(table).toContainText("open and click tracking are off")
  // Story 81: the address stays masked here.
  await expect(table).toContainText("g•••@example.com")
  await expect(page.locator("body")).not.toContainText("gone@example.com")
  await expect(table).toContainText("the address doesn't exist")
  await expect(table).not.toContainText("550")
  await expect(page.locator("body")).not.toContainText("5.1.1")
  // Story 50: the held-back send isn't counted as sent; the list names why, masked.
  await expect(every.locator("td").nth(8)).toHaveText("1")
  const list = page.locator("section[aria-labelledby=email-suppressed]")
  await expect(list.getByRole("heading", { name: "addresses we no longer email" })).toBeVisible()
  await expect(list).toContainText("g•••@example.com")
  await expect(list).toContainText("bounced: the address can't receive email")
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `/tmp/shots/email-numbers-${info.project.name}.png`, fullPage: true })
})
