import { expect, type BrowserContext, type Page } from "@playwright/test"
import { MOCK_URL, TEST_USER, sessionCookie } from "./mock-supabase.mjs"

export const USER_ID: string = TEST_USER.id

interface MockState {
  tables: Record<string, any[]>
  log: { method: string; table: string; body: any }[]
  users: { id: string; email: string; password?: string; app_metadata: Record<string, any>; user_metadata: Record<string, any> }[]
  /** Emails the site "sent" (kept by the stand-in, never delivered). */
  emails: { to: string; subject: string; html: string }[]
  signOuts: { user: string | null; scope: string | null }[]
  /** Files uploaded to storage, as base64. */
  uploads: { path: string; type: string; size: number; data: string }[]
}

/** Read or change the stand-in backend. */
export async function mock(body?: { reset?: boolean; delayMs?: number; seed?: Record<string, any[]>; rpc?: Record<string, unknown>; providers?: Record<string, boolean>; missing?: string[]; faults?: Record<string, number>; factors?: { id: string; friendly_name: string; factor_type: string; status: string }[] }): Promise<MockState> {
  const res = await fetch(`${MOCK_URL}/__control`, body ? { method: "POST", body: JSON.stringify(body) } : undefined)
  return res.json()
}

/** A clean backend with the test account in it, answering after `delayMs`. */
export async function resetMock(delayMs = 0, seed: Record<string, any[]> = {}, rpc: Record<string, unknown> = {}): Promise<void> {
  await mock({
    reset: true,
    delayMs,
    rpc,
    seed: {
      profiles: [{ id: USER_ID, name: "Tess", username: "tess_t", email: "tester@example.com" }],
      my_profile: [
        { id: USER_ID, name: "Tess", email: "tester@example.com", tos_accepted_at: "2026-01-01", privacy_policy_accepted_at: "2026-01-01", date_of_birth: "1999-01-01", account_type: "standard" },
      ],
      ...seed,
    },
  })
}

export async function signIn(context: BrowserContext, baseURL: string, aal: "aal1" | "aal2" = "aal2"): Promise<void> {
  await context.addCookies([{ ...sessionCookie(aal), url: baseURL }])
}

/** A slow phone connection: 400 ms each way and about 50 kB/s. */
export async function throttle(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Network.enable")
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 })
}

/** The note the server holds for the first stop of the only draft. */
export async function savedDraft(): Promise<any | null> {
  const { tables } = await mock()
  return tables.drafts?.[0] ?? null
}

/**
 * Story 88: discover only draws the cards near the screen; the rest are empty
 * slots of the same height. This moves the feed to a plan's slot, as a swipe
 * would, and waits for its card to be drawn.
 */
export async function bringCard(page: Page, id: string): Promise<void> {
  const slot = page.locator(`li[data-slide][data-plan="${id}"]`)
  await slot.waitFor({ state: "attached" })
  await slot.evaluate((el) => el.scrollIntoView({ block: "start" }))
  await page.locator(`li[data-slide][data-plan="${id}"] [data-card-id="${id}"]`).first().waitFor({ state: "attached" })
}

/**
 * Story 94: a new address is never signed in on the spot. This waits for
 * "check your email", then opens the newest emailed sign-in link to `to`
 * in the same page, as its owner would.
 */
export async function openEmailedLink(page: Page, to: string): Promise<void> {
  await expect(page.getByRole("heading", { name: "check your email" })).toBeVisible({ timeout: 20_000 })
  const { emails } = await mock()
  const mail = [...emails].reverse().find((m) => [m.to].flat().includes(to))
  expect(mail, `an email to ${to}`).toBeTruthy()
  const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(mail!.html)?.[1]
  expect(href).toBeTruthy()
  await page.goto(href!.replace(/&amp;/g, "&"))
}
