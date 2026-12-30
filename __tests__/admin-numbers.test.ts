/**
 * Story 80: the admin numbers that disagreed on 11 Dec 2026.
 */
import { describe, expect, it } from "vitest"
import {
  WEEKLY_METRICS,
  bounceReason,
  changeText,
  emailCounts,
  emailCountsByType,
  planMetrics,
  rangeWindow,
  rateText,
  weekLabel,
} from "@/lib/admin-metrics"

describe("trips page stats (all zeros)", () => {
  it("reads itinerary_metrics when Supabase embeds it as an object", () => {
    // One row per plan (UNIQUE itinerary_id), so the embed is an object.
    const embedded = { view_count: 41, like_count: 3, save_count: 2, share_count: 5 }
    expect(planMetrics(embedded)).toEqual({ view_count: 41, like_count: 3, save_count: 2, share_count: 5 })
  })
  it("still reads the list shape", () => {
    expect(planMetrics([{ view_count: 7 }]).view_count).toBe(7)
  })
  it("is zero when there is no row", () => {
    expect(planMetrics(null)).toEqual({ view_count: 0, like_count: 0, save_count: 0, share_count: 0 })
  })
})

describe("the 7 days filter", () => {
  it("covers 7 days, and the period before it is 7 days too", () => {
    const now = new Date("2026-12-11T12:00:00Z")
    const w = rangeWindow("7d", now)
    expect(w.from.toISOString()).toBe("2026-12-04T12:00:00.000Z")
    expect(w.previousFrom.toISOString()).toBe("2026-11-27T12:00:00.000Z")
    expect(rangeWindow("90d", now).from.toISOString()).toBe("2026-09-12T12:00:00.000Z")
  })
})

describe("email counts", () => {
  // Production on 11 Dec: 291 sent with no report back, 19 delivered,
  // a bounce whose status a later "delayed" report overwrote.
  const rows = [
    ...Array.from({ length: 291 }, () => ({ email_type: "signin_alert", status: "sent" })),
    ...Array.from({ length: 19 }, () => ({ email_type: "welcome", status: "delivered", delivered_at: "2026-12-10" })),
    { email_type: "new_like", status: "delayed", bounced_at: "2026-12-09" },
    { email_type: "new_like", status: "bounced", bounced_at: "2026-12-09" },
    { email_type: "countdown_reminder", status: "delayed" },
    { email_type: "welcome", status: "delivered", delivered_at: "2026-12-10", opened_at: "2026-12-10" },
    { email_type: "welcome", status: "failed" },
  ]

  it("does not call unreported mail delivered", () => {
    const c = emailCounts(rows)
    expect(c.sent).toBe(314)
    expect(c.delivered).toBe(20)
    expect(c.noReport).toBe(292)
    expect(c.bounced).toBe(2)
    expect(c.opened).toBe(1)
    expect(c.failed).toBe(1)
    // The old page said "Delivered 13 · 99.7% delivery rate". The rate now agrees with the count.
    expect(rateText(c.delivered, c.sent)).toBe("6.4%")
  })

  it("counts a bounce from bounced_at even when the status says delayed", () => {
    expect(emailCounts([{ email_type: "x", status: "delayed", bounced_at: "2026-12-09" }]).bounced).toBe(1)
  })

  it("a bounce is never also delivered", () => {
    const c = emailCounts([{ email_type: "x", status: "bounced", delivered_at: "2026-12-09", bounced_at: "2026-12-09" }])
    expect(c.delivered).toBe(0)
  })

  it("splits by email type, biggest first", () => {
    const byType = emailCountsByType(rows)
    expect(byType[0].type).toBe("signin_alert")
    const welcome = byType.find((t) => t.type === "welcome")!
    expect(welcome.counts).toMatchObject({ sent: 20, delivered: 20, opened: 1, failed: 1 })
  })
})

describe("bounce reasons in plain words", () => {
  it("names a domain that does not exist (the QA addresses)", () => {
    const payload = JSON.stringify({
      to: ["qa@tinerary.invalid"],
      bounce: {
        type: "Transient",
        subType: "General",
        diagnosticCode: ["smtp; 550 4.4.7 Message expired: unable to deliver in 840 minutes.<421 4.4.0 Unable to lookup DNS for tinerary.invalid>"],
      },
    })
    expect(bounceReason(payload)).toBe("the email domain doesn't exist")
  })
  it("covers the usual kinds", () => {
    expect(bounceReason(JSON.stringify({ bounce: { type: "Permanent", subType: "Suppressed" } }))).toMatch(/won't send here/)
    expect(bounceReason(JSON.stringify({ bounce: { type: "Transient", subType: "MailboxFull" } }))).toBe("the mailbox is full")
    expect(bounceReason(JSON.stringify({ bounce: { type: "Permanent", subType: "General", diagnosticCode: ["550 5.1.1 user unknown"] } }))).toBe(
      "the address doesn't exist",
    )
    expect(bounceReason(null)).toBe("the receiving server refused it")
    expect(bounceReason("not json")).toBe("the receiving server refused it")
  })
  it("is lowercase and never shows the payload", () => {
    const reason = bounceReason(JSON.stringify({ bounce: { type: "Permanent", subType: "General", diagnosticCode: ["smtp; 550 secret-id-123"] } }))
    expect(reason).toBe(reason.toLowerCase())
    expect(reason).not.toMatch(/secret|smtp|550/)
  })
})

describe("weekly report", () => {
  it("has the seven figures the story lists, story 94's two and story 114's two, with a definition for each", () => {
    expect(WEEKLY_METRICS.map((m) => m.label)).toEqual([
      "signups",
      "people who made a trip or event",
      "links copied or shared",
      "shared links opened by someone logged out",
      "guest answers",
      "guest answers moved to an account",
      "steals",
      "tapped steal, signed out",
      "finished the steal screen",
      "send to the group chat, from home",
      "send to the group chat, from a plan",
      "plans with a co-host",
      "stops added by co-hosts",
      "opens on the homepage",
      "opens on discover",
      "opens on a plan",
      "opens on my plans",
      "suggested stops shown",
      "suggested stops added",
      "plans saved with a suggested stop",
      "public plans added",
    ])
    for (const m of WEEKLY_METRICS) {
      expect(m.help.length).toBeGreaterThan(10)
      expect(m.label).toBe(m.label.toLowerCase())
    }
  })
  it("labels a week monday to sunday", () => {
    expect(weekLabel("2026-11-30")).toBe("mon nov 30 – sun dec 6")
  })
  it("says the change from last week", () => {
    expect(changeText(5, 3)).toBe("+2")
    expect(changeText(1, 3)).toBe("−2")
    expect(changeText(2, 2)).toBe("same")
  })
})
