import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { TERMS } from "@/lib/legal/terms"
import { PRIVACY } from "@/lib/legal/privacy"
import { LEGAL_VERSION } from "@/lib/legal/meta"
import { inlinePieces, legalPlainText, showWhatChanged, type LegalDoc } from "@/lib/legal/types"
import { TERMS_VERSION } from "@/lib/send-link"
import { PHASE_2_ENABLED, PHASE_2_ROUTES } from "@/lib/phase2"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

/** The body of a document, without the "what changed" note (which names what was taken out). */
function body(doc: LegalDoc): string {
  return legalPlainText({ ...doc, changed: [] })
}

describe("story 104: the terms and privacy page describe the product that exists", () => {
  it("opens the terms with the plain line about money", () => {
    expect(TERMS.topLine).toBe("tinerary is free. there is nothing to buy on it today. if that changes, we will tell you first.")
  })

  it("promises nothing the product does not do", () => {
    const gone = /\$(49|149|399)\b|stripe|commission|subscription|premium|enterprise|google analytics|\bgps\b|ai-powered|artificial intelligence|partner|marketing cookies|consent banner|refund/i
    for (const doc of [TERMS, PRIVACY]) {
      const hit = body(doc).split("\n").find((line) => gone.test(line))
      expect(hit, `${doc.title} still says: ${hit}`).toBeUndefined()
    }
  })

  it("is not dated 9 feb 2026, and both pages carry the version sign-up records", () => {
    for (const doc of [TERMS, PRIVACY]) {
      expect(doc.effective).not.toMatch(/february 9, 2026|9 feb/i)
      expect(doc.version).toBe(LEGAL_VERSION)
    }
    expect(TERMS_VERSION).toBe(LEGAL_VERSION)
    expect(read("components/email-auth-form.tsx")).not.toContain('"1.0.0"')
  })

  it("says what the product does that the old pages left out", () => {
    const terms = body(TERMS)
    const privacy = body(PRIVACY)
    for (const text of [terms, privacy]) {
      expect(text).toMatch(/first name/)
      expect(text).toMatch(/anyone with (a|the) plan’s link/i)
      expect(text).toMatch(/area/)
      expect(text).toMatch(/steal/)
    }
    expect(terms).toMatch(/no password/)
    expect(terms).toMatch(/link and we email it/)
    for (const company of ["Supabase", "Vercel", "Resend"]) expect(privacy).toContain(company)
    expect(privacy).toMatch(/deleted 30 days later/)
    expect(privacy).toMatch(/keep my account/)
  })

  it("says the same thing as story 103 about what a stolen copy keeps", () => {
    for (const text of [body(TERMS), body(PRIVACY)]) {
      expect(text).toMatch(/doesn’t copy street addresses, notes, photos|does not copy notes, photos, guest names/)
      expect(text).toMatch(/let people with the link steal this/)
    }
  })

  it("lists every kind of email the site sends, with a way to stop it", () => {
    const table = PRIVACY.sections.find((s) => s.id === "emails")!.blocks.find((b) => "table" in b)
    if (!table || !("table" in table)) throw new Error("no email table")
    for (const row of table.table.rows) expect(row[2]?.length ?? 0).toBeGreaterThan(5)
    const labels = table.table.rows.map((r) => r[0]).join("\n")
    // Each subject in lib/email/subjects.ts, by the row that covers it. Billing emails are switched off (story 46).
    const covered: Record<string, RegExp> = {
      welcome: /welcome/,
      sign_in_link: /sign-in link/,
      sign_in_link_first_plan: /sign-in link/,
      sign_in_link_finish_plan: /sign-in link/,
      event_invite: /invitation/,
      cohost_added: /made you a co-host/,
      countdown_reminder: /day-before/,
      password_reset: /password reset/,
      signin_alert: /sign-in alert/,
      account_deletion_warning: /deletion warning/,
      trip_cancelled: /cancelled/,
      one_question: /one question/,
      whats_new: /marketing/,
      season_planning: /marketing/,
      event_planning: /marketing/,
      activity_digest: /daily digest/,
      comment_reply: /replies/,
      terms_update: /changes to our terms/,
    }
    const subjects = read("lib/email/subjects.ts")
    const keys = [...subjects.matchAll(/^ {2}([a-z_]+): \{/gm)].map((m) => m[1])
    for (const key of keys) {
      if (key === "plan_upgrade" || key === "plan_downgrade") continue
      expect(covered[key], `privacy page has no row for the "${key}" email`).toBeDefined()
      expect(labels).toMatch(covered[key])
    }
  })

  it("shows the what-changed note for 30 days, then takes it down", () => {
    const start = new Date(`${TERMS.effectiveIso}T12:00:00Z`)
    expect(showWhatChanged(TERMS.effectiveIso, new Date(start.getTime() + 29 * 86_400_000))).toBe(true)
    expect(showWhatChanged(TERMS.effectiveIso, new Date(start.getTime() + 31 * 86_400_000))).toBe(false)
    expect(TERMS.changed.length).toBeGreaterThan(0)
    expect(PRIVACY.changed.length).toBeGreaterThan(0)
  })

  it("keeps headings and notes lowercase", () => {
    for (const doc of [TERMS, PRIVACY]) {
      for (const line of [doc.title, doc.topLine ?? "", ...doc.changed, ...doc.sections.map((s) => s.title)]) {
        expect(line).toBe(line.toLowerCase())
      }
    }
  })

  it("reads links and bold out of a line", () => {
    expect(inlinePieces("see **this** and [terms](/terms).")).toEqual([
      { text: "see " },
      { text: "this", bold: true },
      { text: " and " },
      { text: "terms", href: "/terms" },
      { text: "." },
    ])
  })
})

describe("story 104: settings and sign-up link to the same two pages, and nothing else sells", () => {
  it("links both pages from settings and from every sign-up form", () => {
    for (const file of ["components/settings-nav.tsx", "components/email-step.tsx", "components/start/send-gate.tsx", "components/email-auth-form.tsx"]) {
      const text = read(file)
      expect(text, file).toContain('href="/terms"')
      expect(text, file).toContain('href="/privacy"')
    }
  })

  it("draws the pages from the reviewed words", () => {
    expect(read("app/terms/page.tsx")).toContain("TERMS")
    expect(read("app/privacy/page.tsx")).toContain("PRIVACY")
  })

  it("keeps prices off every page an ordinary person can open", () => {
    expect(PHASE_2_ENABLED).toBe(false)
    expect(PHASE_2_ROUTES).toContain("/promotion")
    expect(PHASE_2_ROUTES).toContain("/pricing")
    expect(read("app/sitemap.ts")).not.toContain("/pricing")
    // The business settings tab (with "$49–$399/mo") only exists while phase 2 is on.
    expect(read("components/settings-nav.tsx")).toMatch(/!item\.phase2 \|\| PHASE_2_ENABLED/)
    expect(read("app/settings/page.tsx")).toMatch(/PHASE_2_ENABLED && activeSection === "business"/)
  })
})
