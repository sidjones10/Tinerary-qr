import { describe, expect, it } from "vitest"
import { arrangeSeasons, isSeasonReleased, seasonArrivalLine, seasonDateText, seasonHref, type Season } from "@/lib/seasons"

const one: Season = { id: "1", number: 1, title: "Season One", release_month: "2027-01-01", release_date: null, status: "upcoming" }

describe("season date wording", () => {
  it("names only the month until the day is set", () => {
    expect(seasonArrivalLine(one)).toBe("Season One arrives January 2027")
  })

  it("shows the full date once the day is set", () => {
    expect(seasonArrivalLine({ ...one, release_date: "2027-01-14" })).toBe("Season One arrives January 14, 2027")
  })

  it("does not shift the day across timezones", () => {
    expect(seasonDateText({ release_month: "2027-01-01", release_date: "2027-01-01" })).toBe("January 1, 2027")
    expect(seasonDateText({ release_month: "2027-01-01", release_date: "2027-01-31" })).toBe("January 31, 2027")
  })
})

describe("season release", () => {
  it("is not out before its day", () => {
    expect(isSeasonReleased({ ...one, release_date: "2027-01-14" }, "2027-01-13")).toBe(false)
    expect(isSeasonReleased(one, "2027-06-01")).toBe(false)
  })

  it("is out on its day, or when marked released", () => {
    expect(isSeasonReleased({ ...one, release_date: "2027-01-14" }, "2027-01-14")).toBe(true)
    expect(isSeasonReleased({ ...one, status: "released" }, "2026-12-09")).toBe(true)
  })
})

describe("which season leads the page", () => {
  const two: Season = { id: "2", number: 2, title: "Season Two", release_month: "2027-06-01", release_date: null, status: "upcoming" }
  const three: Season = { id: "3", number: 3, title: "Season Three", release_month: "2028-01-01", release_date: null, status: "upcoming" }

  it("before any release: the dated state, nothing current, empty archive", () => {
    const lineup = arrangeSeasons([one], "2026-12-09")
    expect(lineup.current).toBeNull()
    expect(lineup.upcoming?.number).toBe(1)
    expect(lineup.archive).toEqual([])
  })

  it("after release: the season leads and the next one is upcoming", () => {
    const lineup = arrangeSeasons([two, { ...one, status: "released" }], "2027-02-01")
    expect(lineup.current?.number).toBe(1)
    expect(lineup.upcoming?.number).toBe(2)
    expect(lineup.archive).toEqual([])
  })

  it("past seasons move to the archive, newest first", () => {
    const lineup = arrangeSeasons(
      [{ ...one, status: "released" }, { ...two, status: "released" }, { ...three, status: "released" }],
      "2028-02-01",
    )
    expect(lineup.current?.number).toBe(3)
    expect(lineup.archive.map((s) => s.number)).toEqual([2, 1])
    expect(lineup.upcoming).toBeNull()
  })

  it("links a season to its own page", () => {
    expect(seasonHref(one)).toBe("/auteurs/season/1")
  })
})
