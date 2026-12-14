import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/**
 * Story 103, run against real Postgres: a copy stolen from a private plan
 * keeps the stops, times and order and leaves street addresses, notes and
 * photos behind. Stealing from the public view copies no more than it shows.
 * The owner of a private plan can switch stealing off.
 *
 * The source rows here hold street addresses and notes in the open columns
 * on purpose (as before stories 63 and 90), so the copy rule is tested on
 * its own and doesn't lean on the triggers that move them out.
 */

const OWNER = "11111111-1111-4111-8111-111111111111"
const THIEF = "33333333-3333-4333-8333-333333333333"
const STREET = /\b\d{1,6}\s+\w+(\s+\w+)*\s+(st|street|ave|avenue|rd|road|blvd|dr|drive)\b/i

let db: PGlite

async function setup() {
  db = await liveBefore()
  await migrate(db)
  // stop_area() from story 63, as live.
  const area = readFileSync("supabase/migrations/123_stop_addresses.sql", "utf8").match(
    /create or replace function public\.stop_area[\s\S]*?\$\$;\n/i,
  )![0]
  await db.exec(area)
  await db.exec(readFileSync("supabase/migrations/135_steal_from_private.sql", "utf8"))
}

async function plan(opts: { listed: boolean; allowSteal?: boolean }) {
  await as(db, OWNER)
  const p = await one<{ id: string }>(
    db,
    `INSERT INTO itineraries (user_id, title, description, location, cover_image_url, image_url, is_public, show_on_discover, allow_link_steal, start_date, end_date)
     VALUES ($1, 'maya’s 30th', 'door code 4471, park behind the blue gate', 'maya’s place, 412 Elm St, San Antonio, TX 78205',
             'https://x.test/cover.jpg', 'https://x.test/cover.jpg', true, $2, $3, '2027-03-05', '2027-03-06')
     RETURNING id`,
    [OWNER, opts.listed, opts.allowSteal ?? true],
  )
  await db.query(
    `INSERT INTO activities (itinerary_id, user_id, title, description, location, start_time, end_time, order_index, day, image_url, cost)
     VALUES ($1, $2, 'drinks at maya’s', 'ring twice, the bell is broken', 'maya’s place, 412 Elm St, San Antonio, TX 78205', '18:00', '20:00', 0, 1, 'https://x.test/stop.jpg', 0),
            ($1, $2, 'tacos', 'ask for jess, she has our table', 'rosario’s, 910 S Alamo St, San Antonio, TX', '20:30', '22:00', 1, 1, null, 25)`,
    [p.id, OWNER],
  )
  return p.id
}

async function steal(id: string) {
  await as(db, THIEF)
  return (await one<{ id: string }>(db, "SELECT steal_itinerary($1) AS id", [id])).id
}

async function copyOf(id: string) {
  const trip = await one<Record<string, string | null>>(db, "SELECT * FROM itineraries WHERE id = $1", [id])
  const { rows: stops } = await db.query<Record<string, string | number | null>>(
    "SELECT * FROM activities WHERE itinerary_id = $1 ORDER BY order_index",
    [id],
  )
  return { trip, stops }
}

describe("stealing a private plan (story 103)", () => {
  beforeEach(setup)

  it("keeps the stops, times and order", async () => {
    const { stops } = await copyOf(await steal(await plan({ listed: false })))
    expect(stops.map((s) => [s.title, s.start_time, s.end_time, s.order_index, s.day])).toEqual([
      ["drinks at maya’s", "18:00", "20:00", 0, 1],
      ["tacos", "20:30", "22:00", 1, 1],
    ])
  })

  it("contains no street address and no note text", async () => {
    const { trip, stops } = await copyOf(await steal(await plan({ listed: false })))
    const everything = JSON.stringify({ trip, stops })
    expect(everything).not.toMatch(STREET)
    expect(everything).not.toMatch(/78205/)
    for (const note of ["door code", "blue gate", "ring twice", "ask for jess"]) expect(everything).not.toContain(note)
    // The area stays, so the copy still says where things are.
    expect(stops.map((s) => s.location)).toEqual(["maya’s place, San Antonio, TX", "rosario’s, San Antonio, TX"])
    expect(trip.location).toBe("maya’s place, San Antonio, TX")
  })

  it("copies no photos", async () => {
    const { trip, stops } = await copyOf(await steal(await plan({ listed: false })))
    expect(trip.cover_image_url).toBeNull()
    expect(trip.image_url).toBeNull()
    expect(stops.every((s) => s.image_url === null)).toBe(true)
  })

  it("is refused when the owner switched stealing off", async () => {
    const id = await plan({ listed: false, allowSteal: false })
    await as(db, THIEF)
    await expect(db.query("SELECT steal_itinerary($1)", [id])).rejects.toThrow(/turned off stealing/)
  })

  it("is allowed by default", async () => {
    const { rows } = await db.query<{ allow_link_steal: boolean }>(
      "SELECT column_default FROM information_schema.columns WHERE table_name = 'itineraries' AND column_name = 'allow_link_steal'",
    )
    expect(rows.length).toBe(1)
    const id = await plan({ listed: false })
    await expect(steal(id)).resolves.toBeTruthy()
  })
})

describe("stealing from the public view (story 103)", () => {
  beforeEach(setup)

  it("copies only what the public view shows: the area, no notes", async () => {
    const { trip, stops } = await copyOf(await steal(await plan({ listed: true })))
    const everything = JSON.stringify({ trip, stops })
    expect(everything).not.toMatch(STREET)
    for (const note of ["door code", "ring twice", "ask for jess"]) expect(everything).not.toContain(note)
    // The cover is on discover for everyone, so it comes along.
    expect(trip.cover_image_url).toBe("https://x.test/cover.jpg")
  })

  it("ignores the switch: plans on discover can always be stolen", async () => {
    const id = await plan({ listed: true, allowSteal: false })
    await expect(steal(id)).resolves.toBeTruthy()
  })
})
