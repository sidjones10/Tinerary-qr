import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { MIN_AGE } from "@/lib/age"
import { PRIVACY } from "@/lib/legal/privacy"
import { TERMS } from "@/lib/legal/terms"
import { NOTICE_TEMPLATES } from "@/lib/notice-emails"

/** Sid, 24 Dec 2026: 18 everywhere. */
describe("the minimum age is 18 everywhere", () => {
  it("is 18", () => expect(MIN_AGE).toBe(18))

  it.each([
    ["terms", TERMS],
    ["privacy", PRIVACY],
  ])("the %s page says 18 and has no other age", (_name, doc) => {
    const words = JSON.stringify(doc.sections)
    expect(words).toMatch(/18 (or|and) older/)
    expect(words).not.toMatch(/\b13 (or|and) older|under 13|parent or guardian/)
  })

  it("the terms' what-changed note and the notice email both say it went up", () => {
    expect(TERMS.changed.join(" ")).toContain("18 or older to use tinerary. it was 13.")
    expect(NOTICE_TEMPLATES.terms_update.render({ name: "Ana" }).text).toContain("18 or older to use tinerary. it was 13.")
  })

  it.each(["components/email-step.tsx", "components/start/send-gate.tsx", "components/email-auth-form.tsx", "components/consent-dialog.tsx"])(
    "%s uses the one shared age",
    (file) => {
      const source = readFileSync(file, "utf8")
      expect(source).toContain("MIN_AGE")
      expect(source).not.toMatch(/\b13 (or older|years old)|age < 13|13-17/)
    },
  )
})
