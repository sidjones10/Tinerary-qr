import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  GRACE_DAYS,
  WARNING_DAYS,
  KEEP_BUTTON,
  confirmWord,
  confirmMatches,
  deleteAsk,
  deletionDateText,
  scheduledDeletion,
  bannerText,
  keptText,
} from "@/lib/account-deletion"
import { deletionWarningEmail } from "@/lib/emails/account-security"

const read = (p: string) => readFileSync(p, "utf8")

describe("story 36: one delete, under account", () => {
  it("is offered once, on the account tab, and not on privacy", () => {
    expect(read("components/account-settings.tsx")).toMatch(/DeleteAccountDialog/)
    expect(read("components/privacy-settings.tsx")).not.toMatch(/DeleteAccountDialog/)
  })

  it("keeps download your data on privacy", () => {
    expect(read("components/privacy-settings.tsx")).toMatch(/\/api\/user\/export-data/)
  })

  it("schedules through the server, never by writing dates from the browser", () => {
    const dialog = read("components/delete-account-dialog.tsx")
    expect(dialog).toMatch(/request_account_deletion/)
    expect(dialog).not.toMatch(/deletion_scheduled_for/)
    expect(dialog).not.toMatch(/setDate\(/)
  })
})

describe("typing the username to confirm", () => {
  it("asks for the username, and a phrase when there is none", () => {
    expect(confirmWord("maya")).toBe("maya")
    expect(confirmWord("@maya")).toBe("maya")
    expect(confirmWord(null)).toBe("delete my account")
    expect(confirmWord("  ")).toBe("delete my account")
  })

  it("matches the username, ignoring case, spaces and a leading @", () => {
    expect(confirmMatches("maya", "maya")).toBe(true)
    expect(confirmMatches(" @Maya ", "maya")).toBe(true)
    expect(confirmMatches("may", "maya")).toBe(false)
    expect(confirmMatches("", "maya")).toBe(false)
    expect(confirmMatches("DELETE MY ACCOUNT", null)).toBe(true)
    expect(confirmMatches("delete", null)).toBe(false)
  })
})

describe("the copy says what the code does", () => {
  const now = new Date("2026-12-11T15:00:00Z")
  const ask = deleteAsk("maya", now, "America/Chicago")

  it("names the real date, 30 days out", () => {
    expect(GRACE_DAYS).toBe(30)
    expect(WARNING_DAYS).toBe(7)
    expect(ask.body.join(" ")).toContain("sunday, january 10, 2027")
  })

  it("says cancelling takes the keep my account button, not just signing in", () => {
    const text = ask.body.join(" ")
    expect(text).toContain(`"${KEEP_BUTTON}"`)
    expect(text).toMatch(/signing in alone won't stop it/)
    expect(text).toMatch(/email you 7 days before/)
  })

  it("never claims it can't be undone or that it happens now", () => {
    const text = [ask.title, ...ask.body, ask.confirmLabel, ask.yes, ask.no].join(" ")
    expect(text).not.toMatch(/cannot be undone|can't be undone|immediately|right now/)
  })

  it("is lowercase and asks for the username", () => {
    for (const line of [ask.title, ...ask.body, ask.confirmLabel, ask.yes, ask.no, KEEP_BUTTON]) {
      expect(line).toBe(line.toLowerCase())
    }
    expect(ask.confirmLabel).toBe("type maya to confirm")
  })

  it("shows the date as a calendar date in the viewer's zone", () => {
    expect(deletionDateText("2027-01-10T15:00:00Z", "America/Chicago")).toBe("sunday, january 10, 2027")
    expect(deletionDateText("2027-01-10T03:00:00Z", "America/Chicago")).toBe("saturday, january 9, 2027")
  })
})

describe("the signed-in reminder", () => {
  it("shows only while a deletion is pending", () => {
    const now = new Date("2026-12-20T00:00:00Z")
    expect(scheduledDeletion({ account_deleted_at: null, deletion_scheduled_for: null }, now)).toBeNull()
    expect(
      scheduledDeletion({ account_deleted_at: "2026-12-11T00:00:00Z", deletion_scheduled_for: "2027-01-10T00:00:00Z" }, now),
    ).toBe("2027-01-10T00:00:00Z")
    expect(
      scheduledDeletion({ account_deleted_at: "2026-11-01T00:00:00Z", deletion_scheduled_for: "2026-12-01T00:00:00Z" }, now),
    ).toBeNull()
  })

  it("says when, and how to stop it", () => {
    expect(bannerText("2027-01-10T15:00:00Z", "America/Chicago")).toBe(
      "your account will be deleted on sunday, january 10, 2027.",
    )
    expect(KEEP_BUTTON).toBe("keep my account")
    expect(keptText).toBe("your account is staying. nothing will be deleted.")
  })
})

describe("the warning email", () => {
  // Story 45 moved the copy into lib/emails/account-security.ts; check what it renders.
  const mail = deletionWarningEmail({ name: "maya", deletionDate: "2027-01-10T15:00:00Z", daysRemaining: 7 })
  const body = mail.body + mail.text

  it("does not promise that logging in cancels", () => {
    expect(body).not.toMatch(/just log in/i)
    expect(body).toMatch(/keep my account/i)
  })

  it("links to a page that exists", () => {
    expect(body).not.toMatch(/\/settings\/account/)
    expect(body).toMatch(/\/settings\?section=account/)
  })
})

describe("the warning job", () => {
  it("reads scheduled accounts with the server key, not the visitor's", () => {
    const route = read("app/api/cron/send-deletion-warnings/route.ts")
    expect(route).toMatch(/adminClient\(\)/)
    expect(route).not.toMatch(/utils\/supabase\/server/)
  })
})
