import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { resetMock } from "./helpers"
import { PLANS as SEED_PLANS } from "../supabase/seeds/discover-picks/plans.mjs"

/**
 * Story 106: phone screenshots for the Play listing (1080x1920), from the
 * real pages with the seed plans from supabase/seeds/discover-picks. Only
 * runs when STORE_SHOTS names a folder:
 *   STORE_SHOTS=/tmp/shots npx playwright test e2e/store-screenshots.spec.ts --project phone
 */
const OUT = process.env.STORE_SHOTS || ""
test.skip(!OUT, "set STORE_SHOTS to make the Play screenshots")
test.use({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })

const BASE = `http://localhost:${Number(process.env.E2E_PORT || 3100)}`
const OWNER = "a1db626d-cdad-4548-bc32-f0ebb95700ef"
const id = (n: number) => `10600000-0000-4000-8000-${String(n).padStart(12, "0")}`
const slugOf = (title: string) => title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()
const PHOTO = `${BASE}/home/santorini-hero-1080.jpg`

const order = ["santorini", "thailand", "mexico-city", "outer-banks", "oaxaca", "miami-girls"]
type Plan = { key: string; title: string; kind: string; place: string; days: number; line: string; stops: [number, string, string, string][] }
const PLANS = SEED_PLANS as unknown as Plan[]
const plans: Plan[] = order.map((key) => {
  const plan = PLANS.find((p) => p.key === key)
  if (!plan) throw new Error(`no seed plan ${key}`)
  return plan
})
const SANTORINI = plans[0]

const cards = plans.map((p: any, i: number) => ({
  id: id(i + 1),
  slug: slugOf(p.title),
  title: p.title,
  kind: p.kind,
  start_date: null,
  end_date: null,
  date_tbd: true,
  location: p.place.toLowerCase(),
  share_precise_location: true,
  image_url: i === 0 ? PHOTO : null,
  author_id: OWNER,
  author_name: "tinerary picks",
  author_username: "tinerarypicks",
  author_avatar_url: null,
  steals: [41, 18, 23, 9, 12, 30][i],
  saves: [112, 64, 57, 21, 33, 80][i],
  saved: false,
  stop_count: p.stops.length,
  first_stops: p.stops.slice(0, 3).map((s: any[]) => s[1].toLowerCase()),
}))

async function seed() {
  await resetMock(
    0,
    {
      profiles: [{ id: OWNER, name: "tinerary picks", username: "tinerarypicks" }],
      itineraries: cards.map((c: any, i: number) => ({
        id: c.id, slug: c.slug, title: c.title, kind: c.kind, user_id: OWNER, is_public: true, show_on_discover: true,
        location: plans[i].place, date_tbd: true, start_date: null, end_date: null, image_url: c.image_url,
        description: plans[i].line, share_precise_location: true, show_notes_public: true, allow_link_steal: true,
      })),
      itinerary_cover_media: [
        { id: "10610000-0000-4000-8000-000000000001", itinerary_id: id(1), kind: "photo", url: PHOTO, position: 0, under_review: false },
      ],
      activities: SANTORINI.stops.map((s: any[], i: number) => ({
        id: `10620000-0000-4000-8000-${String(i).padStart(12, "0")}`, itinerary_id: id(1), user_id: OWNER,
        title: s[1], day: `Day ${s[0]}`, order_index: i, location: s[3], description: s[2], type: "activity", start_time: null,
      })),
    },
    {
      discover_cards: cards,
      homepage_featured: cards.slice(0, 3).map((c: any, i: number) => ({
        position: i + 1, id: c.id, slug: c.slug, title: c.title, kind: c.kind, location: plans[i].place,
        share_precise_location: true, start_date: null, end_date: null, date_tbd: true,
        stop_count: plans[i].stops.length, day_count: plans[i].days, author_name: "tinerary picks", author_username: "tinerarypicks",
        cover_url: i === 0 ? `${BASE}/home/santorini-card-960.jpg` : null,
        card_url: i === 0 ? `${BASE}/home/santorini-card-480.jpg` : null,
        card_url_2x: i === 0 ? `${BASE}/home/santorini-card-960.jpg` : null,
        card_width: 960, card_height: 1200,
      })),
      resolve_trip_slug: id(1),
      trip_exists: true,
      trip_owner_card: [{ name: "tinerary picks", avatar_url: null, profile_open: true }],
    },
  )
}

async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true })
  await page.waitForLoadState("networkidle").catch(() => null)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

test("home", async ({ page }) => {
  await seed()
  await page.goto("/")
  await shot(page, "1-home")
})

test("a plan", async ({ page }) => {
  await seed()
  await page.goto(`/p/${cards[0].slug}`)
  await expect(page.getByText(SANTORINI.stops[0][1], { exact: false }).first()).toBeVisible({ timeout: 20_000 })
  await shot(page, "2-plan")
})

test("discover", async ({ page }) => {
  await seed()
  await page.goto("/discover?view=full")
  await expect(page.locator("[data-full-screen]")).toBeVisible({ timeout: 20_000 })
  const gotIt = page.getByRole("button", { name: "got it" })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  await shot(page, "3-discover")
})

test("steal this trip", async ({ page }) => {
  await seed()
  await page.goto(`/p/${cards[0].slug}`)
  const steal = page.getByRole("link", { name: "steal this trip" }).filter({ visible: true }).first()
  await expect(steal).toBeVisible({ timeout: 20_000 })
  await steal.click()
  await page.waitForURL(`**/steal/${id(1)}**`)
  await shot(page, "4-steal")
})

test("feature graphic, 1024x500", async ({ browser }) => {
  const shot = `${OUT}/3-discover.png`
  test.skip(!existsSync(shot), "run the discover screenshot first")
  const phone = `data:image/png;base64,${readFileSync(shot).toString("base64")}`
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 })
  await page.setContent(`<!doctype html><html><head>
    <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
    <style>
      body { margin: 0; width: 1024px; height: 500px; overflow: hidden; font-family: "Space Grotesk", sans-serif; color: #1f1420;
        background: linear-gradient(135deg, #ff6fa5 0%, #ff9a4d 100%); position: relative; }
      .words { position: absolute; left: 72px; top: 50%; transform: translateY(-50%); width: 600px; }
      h1 { margin: 0; font-size: 120px; font-weight: 700; letter-spacing: -0.04em; line-height: 1; }
      p { margin: 22px 0 0; font-size: 34px; font-weight: 500; line-height: 1.2; letter-spacing: -0.01em; }
      .phone { position: absolute; right: 100px; top: 44px; width: 220px; height: 391px; border-radius: 36px; overflow: hidden;
        border: 8px solid #1f1420; box-shadow: 10px 10px 0 #1f1420; transform: rotate(4deg); }
      .phone img { width: 100%; height: 100%; object-fit: cover; display: block; }
    </style></head><body>
    <div class="words"><h1>tinerary</h1><p>get the trip out of the group chat.</p></div>
    <div class="phone"><img src="${phone}"></div>
  </body></html>`)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/feature-graphic.png` })
  await page.close()
})
