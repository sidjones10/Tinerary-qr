import { describe, expect, it } from "vitest"
import { NOTICE_TEMPLATES } from "@/lib/notice-emails"
import { LEGAL_EFFECTIVE, LEGAL_EFFECTIVE_ISO } from "@/lib/legal/meta"

describe("story 104: the terms and privacy notice email", () => {
  const mail = NOTICE_TEMPLATES.terms_update.render({ name: "Alex Rivera" })

  it("says the date the new pages take effect, 30 days or more after it can go out", () => {
    expect(LEGAL_EFFECTIVE).toBe("20 january 2027")
    expect(mail.text).toContain("20 january 2027")
    // Sent no earlier than 19 Dec 2026, the old terms' 30 days' notice holds.
    const days = (Date.parse(LEGAL_EFFECTIVE_ISO) - Date.parse("2026-12-19")) / 86_400_000
    expect(days).toBeGreaterThanOrEqual(30)
  })

  it("greets by first name and links both pages", () => {
    expect(mail.text).toMatch(/hi Alex,/)
    expect(mail.html).toContain("/terms")
    expect(mail.html).toContain("/privacy")
    expect(mail.text).toContain("/privacy")
  })

  it("is lowercase copy with no prices, no exclamation marks, and nothing to do", () => {
    expect(mail.subject).toBe("we rewrote our terms and privacy page")
    expect(mail.text).not.toMatch(/!|\$\d/)
    expect(mail.text).toMatch(/you don’t need to do anything/)
  })
})
