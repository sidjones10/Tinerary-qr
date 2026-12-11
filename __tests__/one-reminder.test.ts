// Story 43: one reminder per trip or event, and one push per stop.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  calendarDateText,
  dayBeforeRecipients,
  isDayBeforeReminderDue,
  isStopPushDue,
  recipientTimeZone,
  stopPushRecipients,
} from "@/lib/day-before-reminder"
import { renderDayBeforeEmail } from "@/lib/email-notifications"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")
const MIN = 60 * 1000
/** What a reader sees: no doctype, comments, styles or tags. */
const visible = (html: string) =>
  html
    .replace(/<!DOCTYPE[^>]*>/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")

describe("the day-before reminder", () => {
  it("goes out at 9am on the recipient's clock, the day before", () => {
    // chicago is utc-6 in december: 9am there is 15:00 utc
    expect(isDayBeforeReminderDue("2026-12-12", "America/Chicago", new Date("2026-12-11T14:59:00Z"))).toBe(false)
    expect(isDayBeforeReminderDue("2026-12-12", "America/Chicago", new Date("2026-12-11T15:00:00Z"))).toBe(true)
    expect(isDayBeforeReminderDue("2026-12-12", "America/Chicago", new Date("2026-12-12T05:59:00Z"))).toBe(true)
    // the day itself is too late
    expect(isDayBeforeReminderDue("2026-12-12", "America/Chicago", new Date("2026-12-12T15:00:00Z"))).toBe(false)
  })

  it("is timed for someone ahead of the plan and someone behind it", () => {
    // tokyo, utc+9: 9am on dec 11 is 00:00 utc dec 11
    expect(isDayBeforeReminderDue("2026-12-12", "Asia/Tokyo", new Date("2026-12-11T00:00:00Z"))).toBe(true)
    expect(isDayBeforeReminderDue("2026-12-12", "Asia/Tokyo", new Date("2026-12-10T23:59:00Z"))).toBe(false)
    // los angeles, utc-8: 9am on dec 11 is 17:00 utc
    expect(isDayBeforeReminderDue("2026-12-12", "America/Los_Angeles", new Date("2026-12-11T16:59:00Z"))).toBe(false)
    expect(isDayBeforeReminderDue("2026-12-12", "America/Los_Angeles", new Date("2026-12-11T17:00:00Z"))).toBe(true)
  })

  it("is never sent for a plan with no date", () => {
    expect(isDayBeforeReminderDue(null, "America/Chicago", new Date("2026-12-11T15:00:00Z"))).toBe(false)
    expect(isDayBeforeReminderDue("", "America/Chicago", new Date("2026-12-11T15:00:00Z"))).toBe(false)
  })

  it("uses the zone the person picked, else the plan's", () => {
    expect(recipientTimeZone({ version: 2, timeZone: "eastern" }, "America/Chicago")).toBe("America/New_York")
    expect(recipientTimeZone({ version: 2 }, "America/Chicago")).toBe("America/Chicago")
    expect(recipientTimeZone(null, null)).toBe("America/Los_Angeles")
  })

  it("goes to the owner and everyone who answered i'm in or maybe", () => {
    const answers = [
      { invitee_id: "in", status: "accepted" },
      { invitee_id: "maybe", status: "tentative" },
      { invitee_id: "cant", status: "declined" },
      { invitee_id: "waiting", status: "pending" },
      { invitee_id: "owner", status: "accepted" },
    ]
    expect(dayBeforeRecipients("owner", answers).sort()).toEqual(["in", "maybe", "owner"])
  })

  it("reads the plan date as a calendar date", () => {
    const now = new Date("2026-12-11T15:00:00Z")
    expect(calendarDateText("2026-12-12", now)).toBe("saturday, december 12")
    expect(calendarDateText("2027-01-02", now)).toBe("saturday, january 2, 2027")
  })
})

describe("the day-before email", () => {
  const email = renderDayBeforeEmail({
    name: "Alex",
    title: "Austin Weekend",
    kind: "trip",
    date: "saturday, december 12",
    place: "Austin, TX",
    stops: [
      { title: "Tacos at <Veracruz>", time: "9:00 am", location: "E Cesar Chavez" },
      { title: "Barton Springs", time: "", location: null },
    ],
    planUrl: "https://www.tinerary.com/p/austin-weekend",
    printUrl: "https://www.tinerary.com/itinerary/abc/print",
  })

  it('has the subject "[title] is tomorrow", exactly as typed', () => {
    expect(email.subject).toBe("Austin Weekend is tomorrow")
  })

  it("says title, date, place and the first day's stops, with no countdown", () => {
    for (const body of [visible(email.html), email.text]) {
      expect(body).toContain("Austin Weekend")
      expect(body).toContain("saturday, december 12")
      expect(body).toContain("Austin, TX")
      expect(body).toContain("Barton Springs")
      expect(body).toContain("open the plan")
      expect(body).toContain("print cards")
      expect(body).not.toMatch(/countdown|!/i)
    }
    for (const body of [email.html, email.text]) {
      expect(body).toContain("https://www.tinerary.com/p/austin-weekend")
      expect(body).toContain("https://www.tinerary.com/itinerary/abc/print")
    }
    expect(email.html).toContain("Tacos at &lt;Veracruz&gt;")
    expect(email.html).not.toContain("<Veracruz>")
  })

  it("greets by first name only", () => {
    expect(email.text).toMatch(/^hi Alex,$/m)
  })

  it("says so when the first day has no stops yet", () => {
    const empty = renderDayBeforeEmail({ title: "dinner", kind: "event", date: "friday, december 11", stops: [], planUrl: "u", printUrl: "p" })
    expect(empty.text).toContain("no stops yet")
    expect(empty.text).not.toMatch(/^hi /m)
  })
})

describe("stops", () => {
  it("get one push, 20 minutes before, and none at 45, 10, 5 or at the start", () => {
    expect(isStopPushDue(20 * MIN)).toBe(true)
    for (const ms of [45 * MIN, 10 * MIN, 5 * MIN, 0, -MIN, 24 * 60 * MIN]) {
      expect(isStopPushDue(ms)).toBe(false)
    }
  })

  it("push only to the owner and people who answered i'm in", () => {
    const answers = [
      { invitee_id: "in", status: "accepted" },
      { invitee_id: "maybe", status: "tentative" },
      { invitee_id: "cant", status: "declined" },
    ]
    expect(stopPushRecipients("owner", answers).sort()).toEqual(["in", "owner"])
  })

  it("are pushed by the cron, with no in-app alert row", () => {
    expect(read("app/api/reminders/send/route.ts")).toContain("getActivitiesNeedingReminders")
    const service = read("lib/reminder-service.ts")
    const sendStop = service.slice(service.indexOf("export async function sendActivityReminder"))
    const body = sendStop.slice(0, sendStop.indexOf("\n}\n"))
    expect(body).toContain("sendPushNotification")
    expect(body).not.toContain("createNotification")
  })
})

describe("templates that are no longer sent", () => {
  it("are gone", () => {
    for (const file of ["lib/email-notifications.ts", "app/api/admin/send-email/route.ts", "lib/reminder-service.ts"]) {
      const source = read(file)
      expect(source).not.toContain("sendEventReminderEmail")
      expect(source).not.toContain("sendEventStartedEmail")
    }
  })
})
