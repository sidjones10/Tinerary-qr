import { describe, expect, it } from "vitest"
import { GROWTH_EVENT_ORDER, pivotWeekly } from "@/lib/growth"

describe("pivotWeekly", () => {
  it("groups rows by week, newest first, and sums per event type", () => {
    const result = pivotWeekly([
      { week_start: "2026-11-30", event_type: "share_tapped", total: 2 },
      { week_start: "2026-12-07", event_type: "share_tapped", total: 3 },
      { week_start: "2026-12-07", event_type: "trip_stolen", total: 1 },
      { week_start: "2026-12-07", event_type: "share_tapped", total: 4 },
    ])
    expect(result.map((r) => r.week)).toEqual(["2026-12-07", "2026-11-30"])
    expect(result[0].counts).toEqual({ share_tapped: 7, trip_stolen: 1 })
  })

  it("returns nothing for no rows", () => {
    expect(pivotWeekly([])).toEqual([])
  })
})

describe("GROWTH_EVENT_ORDER", () => {
  it("covers the six events the story asks for", () => {
    expect(GROWTH_EVENT_ORDER).toEqual([
      "share_tapped",
      "link_opened_logged_out",
      "guest_rsvp",
      "trip_saved",
      "trip_stolen",
      "signup_referred",
    ])
  })
})
