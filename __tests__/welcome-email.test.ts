import { describe, it, expect, vi, beforeEach } from "vitest"

// Story 49: the welcome email says "you're in", gives three first steps,
// has one button to /start, no hero photo, and claims only what exists.

const sent: any[] = []
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (args: any) => {
        sent.push(args)
        return { data: { id: "test-id" }, error: null }
      },
    }
  },
}))

// Story 50's suppression check runs before every send; nobody here is suppressed.
vi.mock("@/lib/email-suppression", async (orig) => ({
  ...(await orig<typeof import("@/lib/email-suppression")>()),
  suppressedAmong: async () => new Set<string>(),
}))

process.env.RESEND_API_KEY = "test-key"
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test"
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key"

import { sendWelcomeEmail, welcomeEmailContent, APP_URL } from "@/lib/email-notifications"

const START_URL = `${APP_URL}/start`

function visibleText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
}

describe("welcome email (story 49)", () => {
  beforeEach(() => {
    sent.length = 0
  })

  it("has the subject \"you're in\"", async () => {
    await sendWelcomeEmail("a@example.com", "Alex")
    expect(sent).toHaveLength(1)
    expect(sent[0].subject).toBe("you're in")
  })

  it("lists the three first steps in order", () => {
    const { html, text } = welcomeEmailContent("Alex")
    const body = visibleText(html)
    const a = body.indexOf("start something")
    const b = body.indexOf("send the link")
    const c = body.indexOf("steal a trip")
    expect(a).toBeGreaterThan(-1)
    expect(b).toBeGreaterThan(a)
    expect(c).toBeGreaterThan(b)
    for (const step of ["start something", "send the link", "steal a trip"]) {
      expect(text).toContain(step)
    }
  })

  it("has exactly one button, and it goes to /start", () => {
    const { html } = welcomeEmailContent("Alex")
    const buttons = html.match(/data-email-button/g) || []
    expect(buttons).toHaveLength(1)
    expect(html).toContain(`href="${START_URL}" class="em-btn"`)
  })

  it("has no hero photo and no images at all", () => {
    const { html } = welcomeEmailContent("Alex")
    expect(html).not.toContain("welcome-hero")
    expect(html).not.toMatch(/<img/i)
  })

  it("claims only what exists", () => {
    const { html, text } = welcomeEmailContent("Alex")
    const all = (visibleText(html) + " " + text).toLowerCase()
    for (const claim of [
      "maps",
      "real time",
      "real-time",
      "calendar export",
      "expense splitting",
      "countdown",
      "itinerary",
      "welcome aboard",
      "the world is waiting",
      "!",
    ]) {
      expect(all, claim).not.toContain(claim)
    }
  })

  it("greets by first name as typed, or not at all", () => {
    expect(visibleText(welcomeEmailContent("Alex Rivera").html)).toContain("hi Alex,")
    expect(welcomeEmailContent("Alex Rivera").text).toContain("hi Alex,")
    for (const missing of [null, "", "  ", "traveler", "there"]) {
      const { html, text } = welcomeEmailContent(missing)
      expect(visibleText(html)).not.toMatch(/\bhi\b/)
      expect(text).not.toMatch(/\bhi\b/)
    }
  })

  it("escapes a typed name in the html", () => {
    const { html } = welcomeEmailContent("<b>x</b>")
    expect(html).not.toContain("<b>x</b>")
  })

  it("sends a plain-text version and a preheader", async () => {
    await sendWelcomeEmail("a@example.com", "Alex")
    expect(sent[0].text).toContain(START_URL)
    expect(sent[0].html).toContain("data-preheader")
  })

  it("uses story 41's shared layout", () => {
    const { html } = welcomeEmailContent("Alex")
    expect(html).toContain("data-email-layout")
  })

  it("lowercase copy: no capitalised words in the fixed text", () => {
    const { text } = welcomeEmailContent(null)
    expect(text).toBe(text.toLowerCase())
  })
})
