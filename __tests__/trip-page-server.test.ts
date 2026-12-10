import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { toPublicTripPage } from "@/lib/trip-page-server"
import { tripPreviewDescription } from "@/lib/trip-metadata"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

const row = {
  id: "3a365c3d-0824-4b88-9b1b-04b5043a848e",
  slug: "austin-in-a-weekend",
  title: "Austin in a weekend",
  kind: "trip",
  location: "1100 Congress Ave, Austin, TX",
  start_date: "2027-04-10",
  end_date: "2027-04-11",
  date_tbd: false,
  user_id: "u1",
  share_precise_location: true,
  owner: { name: "Riley Stone", username: "riley", avatar_url: null },
}
const stops = [
  { id: "a", title: "Coffee on South Congress", start_time: null, day_number: 1, location: "1500 S Congress Ave, Austin, TX" },
  { id: "b", title: "Barton Springs", start_time: null, day_number: 2, location: null },
]

describe("trip page, first HTML", () => {
  it("carries the title, dates and every stop for a public trip", () => {
    const trip = toPublicTripPage(row, stops)
    expect(trip.title).toBe("Austin in a weekend")
    expect(trip.start_date).toBe("2027-04-10")
    expect(trip.host_name).toBe("Riley Stone")
    expect(trip.days.flatMap((day) => day.activities.map((stop) => stop.title))).toEqual([
      "Coffee on South Congress",
      "Barton Springs",
    ])
  })

  it("does not put a precise place in the HTML when the organiser turned that off", () => {
    const trip = toPublicTripPage({ ...row, share_precise_location: false }, stops)
    expect(trip.location).not.toContain("1100 Congress")
    expect(JSON.stringify(trip.days)).not.toContain("1500 S Congress")
  })

  it("is handed to the page by the server, with no sign-in check in the way", () => {
    const page = read("app/p/[slug]/page.tsx")
    expect(page).toContain("loadPublicTripPage(id)")
    expect(page).toContain("initial={initial}")
    // The server read uses the anonymous key only: no cookies, no session.
    const loader = read("lib/trip-page-server.ts")
    expect(loader).not.toMatch(/cookies\(|getUser\(|getSession\(/)
    expect(loader).toContain('.eq("is_public", true)')
  })

  it("puts the preview tags in <head> for every fetcher", () => {
    expect(read("next.config.mjs")).toContain("htmlLimitedBots: /.*/")
  })
})

describe("og:description", () => {
  it("is the dates, the place and the first three stops", () => {
    expect(
      tripPreviewDescription({ dateRange: "Apr 10 – 11, 2027", location: "Austin, TX", stops: ["a", "b", "c", "d"] }),
    ).toBe("Apr 10 – 11, 2027 · Austin, TX · a, b, c")
  })

  it("leaves out whatever the trip does not have", () => {
    expect(tripPreviewDescription({ dateRange: null, location: null, stops: ["dinner"] })).toBe("dinner")
    expect(tripPreviewDescription({ dateRange: null, location: null, stops: [] })).toBe("See it on Tinerary.")
  })
})
