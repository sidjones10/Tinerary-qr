import { expect, test, type Page } from "@playwright/test"
import { mock, resetMock, signIn, USER_ID } from "./helpers"

/**
 * Story 64: photos open in a full-screen viewer ("3 of 12", swipe, arrows,
 * escape), each can carry a caption, and on a trip they are filed by day,
 * with each day of the plan showing its first few. Pictures are made
 * smaller (longest side 2000px) before they upload.
 */

const TRIP_ID = "64646464-6464-4646-8646-646464646464"
const OWNER_ID = "66666666-6666-4666-8666-666666666666"
const SLUG = "lake-weekend-ph64"
// Story 91: the plan's share link (the mock's default: its id without dashes). Only it puts a visitor on the plan.
const SHARE_LINK = TRIP_ID.replace(/-/g, "")

const pic = (colour: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${colour}"/></svg>`)}`

const PHOTOS = [
  { id: "p1", url: pic("#f43f5e"), caption: "sunset off the dock", by: "Priya", day: 2, can_remove: true, can_edit: true },
  { id: "p2", url: pic("#f97316"), caption: null, by: "Maya", day: null, can_remove: false, can_edit: false },
  { id: "p3", url: pic("#0ea5e9"), caption: "first coffee", by: "Maya", day: 1, can_remove: false, can_edit: false },
  { id: "p4", url: pic("#22c55e"), caption: "the boat", by: "Maya", day: 2, can_remove: false, can_edit: false },
]

function seed({ kind = "trip", role = "group", you = USER_ID as string | null, photos = PHOTOS as unknown[] } = {}) {
  const isTrip = kind === "trip"
  return resetMock(
    0,
    {
      profiles: [
        { id: USER_ID, name: "Priya", username: "priya" },
        { id: OWNER_ID, name: "Maya", username: "maya" },
      ],
      itineraries: [
        {
          id: TRIP_ID, slug: SLUG, title: isTrip ? "Lake weekend" : "Birthday dinner", kind, location: "Canyon Lake, TX",
          start_date: "2027-02-05", end_date: isTrip ? "2027-02-07" : "2027-02-05", date_tbd: false, user_id: OWNER_ID,
          is_public: true, show_on_discover: true, share_precise_location: true, timezone: "America/Chicago",
        },
      ],
      activities: [
        { id: "a1", itinerary_id: TRIP_ID, title: "Coffee at the marina", day: 1, order_index: 0, start_time: "2027-02-05T15:00:00Z" },
        { id: "a2", itinerary_id: TRIP_ID, title: "Boat day", day: isTrip ? 2 : 1, order_index: 1, start_time: isTrip ? "2027-02-06T16:00:00Z" : "2027-02-05T18:00:00Z" },
      ],
    },
    {
      resolve_trip_slug: TRIP_ID,
      trip_exists: true,
      trip_owner_card: [{ name: "Maya", avatar_url: null, profile_open: true }],
      trip_whos_in: [{ first_name: "Maya", response: "going" }],
      trip_extras: {
        role,
        you,
        on_discover: true,
        // Story 62: visitors see photos only once the owner made them public.
        photos_public: true,
        currency: "USD",
        on: { photos: true, packing: false, expenses: false, comments: false },
        photos,
      },
    },
  )
}

async function open(page: Page) {
  await page.goto(`/p/${SHARE_LINK}`)
  await expect(page.getByRole("heading", { name: "extras" })).toBeVisible()
}

const viewer = (page: Page) => page.getByRole("dialog", { name: /photo/ })

async function allTextTwiceAsBig(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize))
    document.documentElement.style.fontSize = "200%"
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"))
  })
}

async function inside(page: Page, name: string | RegExp) {
  const box = (await viewer(page).getByRole("button", { name }).boundingBox())!
  const { width, height } = page.viewportSize()!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
}

test.describe("logged out, with the share link (story 91: group photos are for people on the plan)", () => {
  test("photos are grouped by day, with captions, and no day last", async ({ page }) => {
    await seed({ role: "group", you: null })
    await open(page)
    const section = page.getByRole("region", { name: "photos by day" })
    const heads = await section.getByRole("heading").allInnerTexts()
    expect(heads.map((h) => h.trim())).toEqual(["day 1 · fri", "day 2 · sat", "no day"])
    await expect(section.getByText("sunset off the dock")).toBeVisible()
    await expect(section.getByRole("img", { name: "first coffee" })).toBeVisible()
    await expect(section.getByRole("img", { name: "photo from Maya" })).toBeVisible()
  })

  test("the viewer opens full screen, counts, moves with arrows and buttons, and closes with escape", async ({ page }) => {
    await seed({ role: "group", you: null })
    await open(page)
    await page.getByRole("button", { name: "open photo: first coffee" }).click()
    const v = viewer(page)
    await expect(v).toBeVisible()
    const box = (await v.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1)
    expect(box.height).toBeGreaterThanOrEqual(page.viewportSize()!.height - 1)
    await expect(v.getByText("1 of 4", { exact: true })).toBeVisible()
    await expect(v.getByText("first coffee")).toBeVisible()
    await page.keyboard.press("ArrowRight")
    await expect(v.getByText("2 of 4", { exact: true })).toBeVisible()
    await expect(v.getByText("sunset off the dock")).toBeVisible()
    await v.getByRole("button", { name: "next photo" }).click()
    await expect(v.getByText("3 of 4", { exact: true })).toBeVisible()
    await page.keyboard.press("ArrowLeft")
    await v.getByRole("button", { name: "previous photo" }).click()
    await expect(v.getByText("1 of 4", { exact: true })).toBeVisible()
    // A visitor can't change anything.
    await expect(v.getByRole("button", { name: /edit caption/ })).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(v).toHaveCount(0)
    await page.getByRole("button", { name: "open photo: first coffee" }).click()
    await viewer(page).getByRole("button", { name: "close photos" }).click()
    await expect(viewer(page)).toHaveCount(0)
  })

  test("a swipe moves to the next and previous photo", async ({ page }) => {
    await seed({ role: "group", you: null })
    await open(page)
    await page.getByRole("button", { name: "open photo: first coffee" }).click()
    const img = viewer(page).getByRole("img", { name: "first coffee" })
    const b = (await img.boundingBox())!
    const y = b.y + b.height / 2
    await page.mouse.move(b.x + b.width * 0.8, y)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.5, y, { steps: 4 })
    await page.mouse.move(b.x + b.width * 0.2, y, { steps: 4 })
    await page.mouse.up()
    await expect(viewer(page).getByText("2 of 4", { exact: true })).toBeVisible()
    const c = (await viewer(page).getByRole("img", { name: "sunset off the dock" }).boundingBox())!
    await page.mouse.move(c.x + c.width * 0.2, y)
    await page.mouse.down()
    await page.mouse.move(c.x + c.width * 0.8, y, { steps: 6 })
    await page.mouse.up()
    await expect(viewer(page).getByText("1 of 4", { exact: true })).toBeVisible()
  })

  test("each day of the plan shows its first photos, and see all opens that day's photos", async ({ page }) => {
    await seed({ role: "group", you: null })
    await open(page)
    const plan = page.locator("section", { has: page.getByRole("heading", { name: "the plan" }) })
    const day2 = plan.getByRole("list", { name: "day 2 photos" })
    await expect(day2.getByRole("img")).toHaveCount(2)
    await plan.getByRole("button", { name: "see all day 2 photos" }).click()
    await expect(page.getByRole("heading", { name: "day 2 · sat" })).toBeInViewport()
  })

  test("the viewer's buttons stay on screen with all text at twice its size", async ({ page }) => {
    await seed({ role: "group", you: null })
    await open(page)
    await page.getByRole("button", { name: "open photo: first coffee" }).click()
    await allTextTwiceAsBig(page)
    await inside(page, "close photos")
    await inside(page, "next photo")
    await inside(page, "previous photo")
    await expect(viewer(page).getByText("1 of 4", { exact: true })).toBeInViewport()
  })
})

test("an event's photos are one set, with no days", async ({ page }) => {
  await seed({ kind: "event", role: "group", you: null, photos: PHOTOS.map((p) => ({ ...p, day: null })) })
  await open(page)
  const section = page.getByRole("region", { name: "photos" })
  await expect(section.getByRole("img")).toHaveCount(4)
  await expect(page.getByText(/^day \d · /)).toHaveCount(0)
  await expect(page.getByText("no day", { exact: true })).toHaveCount(0)
})

/** A JPEG made by the browser at the given size, with an EXIF "taken" date spliced in. */
async function photoFile(page: Page, width: number, height: number, taken: string): Promise<Buffer> {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement("canvas")
      c.width = w
      c.height = h
      const x = c.getContext("2d")!
      x.fillStyle = "#f97316"
      x.fillRect(0, 0, w, h)
      return c.toDataURL("image/jpeg", 0.5).split(",")[1]
    },
    [width, height],
  )
  const jpeg = Buffer.from(b64, "base64")
  const ascii = Buffer.from(taken + "\0", "ascii")
  const tiff = Buffer.alloc(44)
  tiff.write("II", 0, "ascii"); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4)
  tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18); tiff.writeUInt32LE(0, 22)
  tiff.writeUInt16LE(1, 26); tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(ascii.length, 32); tiff.writeUInt32LE(44, 36); tiff.writeUInt32LE(0, 40)
  const app1 = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff, ascii])
  const head = Buffer.from([0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255])
  return Buffer.concat([jpeg.subarray(0, 2), head, app1, jpeg.subarray(2)])
}

/** Width and height from a JPEG's frame header, wherever it sits in the upload. */
function jpegSize(data: Buffer): { width: number; height: number } | null {
  for (let i = 0; i + 9 < data.length; i++) {
    if (data[i] === 0xff && (data[i + 1] === 0xc0 || data[i + 1] === 0xc2)) {
      return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) }
    }
  }
  return null
}

test.describe("signed in, in the group", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!)
  })

  test("adding a photo suggests its day from the photo's date, keeps a caption, and uploads it at most 2000px", async ({ page }) => {
    await seed()
    await open(page)
    const file = await photoFile(page, 3000, 1000, "2027:02:06 21:14:00")
    await page.getByLabel("choose photos to add").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: file })
    const sheet = page.getByRole("group", { name: "IMG_0001.jpg" })
    await expect(sheet.getByLabel("day")).toHaveValue("2")
    const options = await sheet.getByLabel("day").locator("option").allInnerTexts()
    expect(options).toEqual(["no day", "day 1 · fri", "day 2 · sat", "day 3 · sun"])
    await sheet.getByLabel("caption").fill("night swim")
    await page.getByRole("button", { name: "add 1 photo" }).click()
    await expect.poll(async () => (await mock()).log.filter((l) => l.table === "trip_photo_add").length).toBe(1)
    const { log, uploads } = await mock()
    const call = log.find((l) => l.table === "trip_photo_add")!.body
    expect(call.p_day).toBe(2)
    expect(call.p_caption).toBe("night swim")
    expect(call.p_width).toBe(2000)
    expect(call.p_height).toBe(667)
    expect(call.p_taken_at).toMatch(/^2027-02-06T21:14:00/)
    expect(uploads).toHaveLength(1)
    expect(jpegSize(Buffer.from(uploads[0].data, "base64"))).toEqual({ width: 2000, height: 667 })
  })

  test("whoever added a photo can change its caption and day in the viewer", async ({ page }) => {
    await seed()
    await open(page)
    await page.getByRole("button", { name: "open photo: sunset off the dock" }).click()
    const v = viewer(page)
    await v.getByRole("button", { name: "edit caption" }).click()
    await v.getByLabel("caption").fill("sunset, day two")
    await v.getByLabel("day").selectOption("3")
    await v.getByRole("button", { name: "save" }).click()
    await expect.poll(async () => (await mock()).log.filter((l) => l.table === "trip_photo_edit").length).toBe(1)
    const call = (await mock()).log.find((l) => l.table === "trip_photo_edit")!.body
    expect(call).toEqual({ p_photo_id: "p1", p_caption: "sunset, day two", p_day: 3 })
  })

  test("someone else's photo can't be edited", async ({ page }) => {
    await seed()
    await open(page)
    await page.getByRole("button", { name: "open photo: first coffee" }).click()
    await expect(viewer(page).getByRole("button", { name: "edit caption" })).toHaveCount(0)
  })
})
