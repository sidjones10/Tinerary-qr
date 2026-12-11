import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  ALERT_FILTERS,
  WELCOME_ALERT,
  answerAlert,
  commentAlert,
  countsForBadge,
  coverPromptAlert,
  dayBeforeAlert,
  displayAlertText,
  followerAlert,
  inviteAlert,
  isReminder,
  likeAlert,
  matchesFilter,
  mentionAlert,
  sentAlert,
  viewsAlert,
} from "@/lib/alerts"
import { SENT_REMINDER_TYPES, reminderToSend } from "@/lib/reminder-utils"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")
const MIN = 60 * 1000
const HOUR = 60 * MIN

describe("alert filters", () => {
  it('are "all", "invites" and "activity", with no bookings or system', () => {
    expect(ALERT_FILTERS.map((f) => f.label)).toEqual(["all", "invites", "activity"])
    const page = read("app/notifications/page.tsx")
    expect(page).not.toMatch(/bookings|booking_confirmation|system_message|>system</i)
  })

  it("puts invitations under invites and what other people did under activity", () => {
    expect(matchesFilter({ type: "invitation" }, "invites")).toBe(true)
    expect(matchesFilter({ type: "itinerary_rsvp" }, "invites")).toBe(false)
    for (const type of ["itinerary_rsvp", "new_comment", "like", "follower"]) {
      expect(matchesFilter({ type }, "activity")).toBe(true)
    }
    expect(matchesFilter({ type: "invitation" }, "activity")).toBe(false)
  })

  it("shows reminders and your own sends under all only", () => {
    const reminder = { type: "system_message", metadata: { reminderType: "1_day" } }
    const sent = { type: "system_message", metadata: null }
    for (const alert of [reminder, sent]) {
      expect(matchesFilter(alert, "all")).toBe(true)
      expect(matchesFilter(alert, "invites")).toBe(false)
      expect(matchesFilter(alert, "activity")).toBe(false)
    }
  })
})

describe("menu badge", () => {
  it("counts invites and answers, and nothing else", () => {
    expect(countsForBadge({ type: "invitation" })).toBe(true)
    expect(countsForBadge({ type: "itinerary_rsvp" })).toBe(true)
    for (const type of ["system_message", "new_comment", "like", "follower", "view_milestone", "first_post"]) {
      expect(countsForBadge({ type })).toBe(false)
    }
  })

  it("never counts a reminder", () => {
    const reminder = { type: "system_message", metadata: { reminderType: "20_minutes" } }
    expect(isReminder(reminder)).toBe(true)
    expect(countsForBadge(reminder)).toBe(false)
  })

  it("is counted that way in the database query", () => {
    const service = read("lib/notification-service.ts")
    expect(service).toContain('.in("type", [...BADGE_TYPES])')
  })
})

describe("one reminder per trip or event", () => {
  it("is sent the day before and at no other time", () => {
    expect(SENT_REMINDER_TYPES).toEqual(["1_day"])
    expect(reminderToSend(24 * HOUR)).toBe("1_day")
    for (const ms of [5 * 24 * HOUR, 2 * 24 * HOUR, 15 * HOUR, 2 * HOUR, 45 * MIN, 20 * MIN, 10 * MIN, 5 * MIN, 0]) {
      expect(reminderToSend(ms)).toBeNull()
    }
  })

  it("is not sent again for each stop", () => {
    const route = read("app/api/reminders/send/route.ts")
    expect(route).not.toContain("sendActivityReminder")
    expect(route).not.toContain("getActivitiesNeedingReminders")
    expect(read("lib/reminder-service.ts")).toContain("reminderToSend(millisUntilStart)")
  })
})

describe("alert wording", () => {
  const every = [
    sentAlert({ title: "weekend away", isPublic: true, showOnDiscover: false }),
    sentAlert({ title: "weekend away", isPublic: true, showOnDiscover: true }),
    answerAlert({ name: "riley", status: "accepted", title: "weekend away" }),
    answerAlert({ name: "riley", status: "tentative", title: "weekend away" }),
    answerAlert({ name: "riley", status: "declined", title: "weekend away" }),
    inviteAlert({ sender: "riley", title: "weekend away" }),
    dayBeforeAlert({ title: "weekend away", kind: "trip" }),
    coverPromptAlert({ title: "weekend away", kind: "event" }),
    commentAlert({ name: "riley", title: "weekend away", preview: "see you there" }),
    followerAlert({ name: "riley", username: "riley" }),
    likeAlert({ name: "riley", title: "weekend away" }),
    viewsAlert({ views: 1000, title: "weekend away" }),
    mentionAlert({ business: "cafe", title: "weekend away", by: "riley" }),
    WELCOME_ALERT,
  ]

  it("has no emoji, no exclamation marks and no capitals of its own", () => {
    for (const alert of every) {
      const text = `${alert.title} ${alert.message}`
      expect(text).not.toMatch(/!/)
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(text).toBe(text.toLowerCase())
      expect(text).not.toMatch(/amazing|itinerar|published/i)
    }
  })

  it('says "your link is ready" for a private send and "it\'s public" only for a public one', () => {
    expect(sentAlert({ title: "t", isPublic: true, showOnDiscover: false }).title).toBe("your link is ready")
    expect(sentAlert({ title: "t", isPublic: false, showOnDiscover: true }).title).toBe("your link is ready")
    expect(sentAlert({ title: "t", isPublic: true, showOnDiscover: true }).title).toBe("it's public")
  })

  it("says who answered and how", () => {
    expect(answerAlert({ name: "riley", status: "accepted", title: "t" }).title).toBe("riley is in")
    expect(answerAlert({ name: "riley", status: "tentative", title: "t" }).title).toBe("riley said maybe")
    expect(answerAlert({ name: "riley", status: "declined", title: "t" }).title).toBe("riley can't make it")
  })

  it("is no longer written with emoji or exclamation marks anywhere alerts are created", () => {
    for (const file of [
      "lib/notification-service.ts",
      "lib/reminder-service.ts",
      "lib/itinerary-service.ts",
      "app/actions/rsvp-actions.ts",
      "app/api/rsvp/route.ts",
      "app/api/itineraries/[id]/rsvp/route.ts",
      "app/api/invitations/rsvp-link/route.ts",
      "app/api/invitations/[id]/respond/route.ts",
      "app/api/invitations/send/route.ts",
    ]) {
      const src = read(file)
      expect(src, file).not.toMatch(/title: [`"][^`"\n]*(!|\p{Extended_Pictographic})/u)
      expect(src, file).not.toMatch(/Have an amazing time|Published!/)
    }
  })
})

describe("older alerts on screen", () => {
  it("lose their emoji and exclamation marks; the rows themselves are untouched", () => {
    expect(displayAlertText("🎉 Your event has started!", "title")).toBe("your event has started")
    expect(displayAlertText("✈️ 20 minutes until your trip!", "title")).toBe("20 minutes until your trip")
    expect(displayAlertText('"NYC" is happening now. Have an amazing time!')).toBe('"NYC" is happening now.')
    // Titles and names people typed are never lowercased, in new alerts or old ones.
    expect(displayAlertText('Maya McAllister liked "Dinner at Loro"', "title")).toBe('Maya McAllister liked "Dinner at Loro"')
    expect(displayAlertText('"Dinner at Loro" is ready. send the link to your friends.')).toBe('"Dinner at Loro" is ready. send the link to your friends.')
    expect(displayAlertText('Your trip "Lisbon with Priya" starts Tomorrow!')).toBe('your trip "Lisbon with Priya" starts tomorrow.')
    expect(displayAlertText("New like on your trip", "title")).toBe("new like on your trip")
    expect(displayAlertText("see you there...")).toBe("see you there...")
    expect(displayAlertText(null)).toBe("")
  })
})
