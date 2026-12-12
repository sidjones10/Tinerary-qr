/**
 * Story 63: a public plan can hide the exact address.
 */
import { describe, expect, it } from "vitest"
import { findStreetAddress, looksLikeStreetAddress, placeForCards, shownPlace, stopArea, takeStreetAddress } from "@/lib/stop-address"
import { toPublicTripPage } from "@/lib/trip-page-server"

describe("what counts as a street address", () => {
  it.each([
    ["dinner at 1418 W Magnolia Ave", "1418 W Magnolia Ave"],
    ["910 S Alamo St, San Antonio", "910 S Alamo St"],
    ["meet at 22 elm street at 7", "22 elm street"],
    ["1000 5th Ave", "1000 5th Ave"],
  ])("finds it in %s", (text, address) => {
    expect(findStreetAddress(text)).toBe(address)
  })

  it.each(["rosario's", "maya's place", "bring 2 bottles", "Brackenridge Park", "Austin, TX", "the 3 of us"])("leaves %s alone", (text) => {
    expect(looksLikeStreetAddress(text)).toBe(false)
  })
})

describe("the area of a place", () => {
  it.each([
    ["maya's place, 1418 W Magnolia Ave, San Antonio, TX 78201", "maya's place, San Antonio, TX"],
    ["1000 5th Ave, New York, NY", "New York, NY"],
    ["910 S Alamo", null],
    ["Austin, TX", "Austin, TX"],
    ["rosario's", "rosario's"],
    ["", null],
  ])("%s keeps %s", (place, area) => {
    expect(stopArea(place)).toBe(area)
  })

  it("link previews and discover cards never carry a street address", () => {
    expect(placeForCards("1100 Congress Ave, Austin, TX")).toBe("Austin, TX")
  })
})

describe("\"hide it\" moves the address out of a name or note", () => {
  it("leaves the rest as typed, tidied", () => {
    expect(takeStreetAddress("dinner at 1418 W Magnolia Ave, bring chips")).toEqual({
      rest: "dinner, bring chips",
      address: "1418 W Magnolia Ave",
    })
    expect(takeStreetAddress("1418 W Magnolia Ave")).toEqual({ rest: "", address: "1418 W Magnolia Ave" })
    expect(takeStreetAddress("bring chips")).toBeNull()
  })
})

describe("what a stop's place shows", () => {
  it("is the exact address for someone given it", () => {
    expect(shownPlace("rosario's, San Antonio", "rosario's, 910 S Alamo St, San Antonio", { listed: true })).toBe(
      "rosario's, 910 S Alamo St, San Antonio",
    )
  })
  it("is the area on a listed plan for anyone else, even before the database has moved it", () => {
    expect(shownPlace("rosario's, 910 S Alamo St, San Antonio", null, { listed: true })).toBe("rosario's, San Antonio")
  })
  it("is what was typed on a plan not on discover", () => {
    expect(shownPlace("910 S Alamo St", null, { listed: false })).toBe("910 S Alamo St")
  })
})

describe("the first HTML of a public plan (logged out)", () => {
  const row = {
    id: "3a365c3d-0824-4b88-9b1b-04b5043a848e",
    slug: "maya-turns-30",
    title: "maya turns 30",
    kind: "event",
    location: "1418 W Magnolia Ave, San Antonio, TX",
    start_date: "2027-04-10",
    end_date: "2027-04-10",
    date_tbd: false,
    user_id: "u1",
    share_precise_location: true,
    show_on_discover: true,
  }
  const stops = [
    { id: "a", title: "dinner", start_time: null, location: "maya's place, 1418 W Magnolia Ave, San Antonio, TX 78201" },
    { id: "b", title: "drinks", start_time: null, location: "rosario's, 910 S Alamo St, San Antonio" },
  ]

  it("holds no street address on a plan listed on discover", () => {
    const trip = toPublicTripPage(row, stops)
    const html = JSON.stringify(trip)
    expect(html).not.toMatch(/1418|Magnolia|910|Alamo St|78201/)
    expect(trip.days[0].activities.map((s) => s.location)).toEqual(["maya's place, San Antonio, TX", "rosario's, San Antonio"])
    expect(trip.location).toBe("San Antonio, TX")
  })

  it("story 91: holds no exact address on a plan that is not on discover either, unless the visitor is on the plan", () => {
    expect(JSON.stringify(toPublicTripPage({ ...row, show_on_discover: false }, stops))).not.toContain("910 S Alamo St")
    const invited = toPublicTripPage({ ...row, show_on_discover: false }, stops, null, { b: "rosario's, 910 S Alamo St, San Antonio" }, undefined, true)
    expect(JSON.stringify(invited)).toContain("910 S Alamo St")
  })

  it("holds the exact addresses the database hands this visitor", () => {
    const trip = toPublicTripPage(row, stops, null, { b: "rosario's, 910 S Alamo St, San Antonio" })
    expect(trip.days[0].activities.map((s) => s.location)).toEqual(["maya's place, San Antonio, TX", "rosario's, 910 S Alamo St, San Antonio"])
  })
})
