/**
 * Story 41: one email layout, matching the site.
 *
 * Every email goes through emailLayout() (lib/email/layout.ts): a text
 * wordmark, one gradient header band with a solid fallback, body, one
 * primary button, footer. No web-font imports, no retired logo, palette or
 * tagline, a plain-text part on every send, and trip links on /p/.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const sendMock = vi.fn(async (_payload: { html: string; text?: string; subject: string }) => ({ data: { id: "re_test" }, error: null }))
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendMock }
  },
}))

// The slug lookup for /p/ links reads itineraries with the service role.
// Story 46 switches billing emails off; the plan-change template is kept for
// when billing is real, so this layout test turns the switch on to check it.
// __tests__/billing-emails-off.test.ts proves the real switch is off.
vi.mock("@/lib/billing-emails", () => ({ BILLING_EMAILS_ENABLED: true }))
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => ({
      select: () => ({
        // story 50's suppression check: nobody is suppressed
        in: async () => ({ data: [], error: null }),
        eq: () => ({
          maybeSingle: async () =>
            table === "itineraries" ? { data: { slug: "austin-weekend" }, error: null } : { data: null, error: null },
        }),
      }),
      insert: async () => ({ error: null }),
    }),
  }),
}))

process.env.RESEND_API_KEY = "re_test_key"
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co"
process.env.SUPABASE_SERVICE_ROLE_KEY = "service"

import { emailLayout, htmlToText, EMAIL_FONT_STACK } from "@/lib/email/layout"
import { EMAIL_COPY, emailCopy, type EmailType } from "@/lib/email/subjects"
import * as mail from "@/lib/email-notifications"
import * as activity from "@/lib/activity-emails"
import { BRAND_PINK, BRAND_ORANGE } from "@/lib/brand"
import { EMAIL_ORIGIN } from "@/lib/email/links"

const RETIRED = [
  /@import/i,
  /nohemi/i,
  /onlinewebfonts/i,
  /fonts\.googleapis/i,
  /nunito/i,
  /tinerary-logo\.png/,
  /welcome-hero\.jpg/,
  /summer-planning-hero\.jpg/,
  /the world is waiting/i,
  /see you there!/i,
  /#D4792C/i, // old orange
  /#F8F3EF/i, // old cream
  /#FCFAF8/i,
  /TiNERARY/,
]

function expectSiteLook(html: string) {
  for (const bad of RETIRED) expect(html, `found ${bad}`).not.toMatch(bad)
}

describe("emailLayout", () => {
  const out = emailLayout({
    preheader: "the plan for saturday",
    heading: "sign in to tinerary",
    body: "<p>this button signs you in.</p>",
    button: { label: "sign in", url: "https://www.tinerary.com/auth/confirm?x=1&y=2" },
    footerNote: "you asked for this link.",
  })

  it("uses the site's wordmark, header band and no retired brand", () => {
    expect(out.html).toContain(">tinerary<")
    expectSiteLook(out.html)
  })

  it("has the pink-orange gradient with a solid fallback for clients that drop gradients", () => {
    expect(out.html).toContain(`linear-gradient(135deg, ${BRAND_PINK} 0%, ${BRAND_ORANGE} 100%)`)
    expect(out.html).toMatch(new RegExp(`bgcolor="${BRAND_PINK}"`, "i"))
    expect(out.html).toMatch(new RegExp(`background-color:\\s*${BRAND_PINK}`, "i"))
  })

  it("supports light and dark mode", () => {
    expect(out.html).toContain('name="color-scheme" content="light dark"')
    expect(out.html).toContain("prefers-color-scheme: dark")
  })

  it("is single column, readable at 375px: 16px body, 44px button, 600px max", () => {
    expect(out.html).toContain('name="viewport" content="width=device-width, initial-scale=1"')
    expect(out.html).toMatch(/max-width:\s*600px/)
    expect(out.html).toMatch(/font-size:\s*16px/)
    expect(out.html).not.toMatch(/font-size:\s*1[0-5]px/)
    expect(out.html).toMatch(/height="44"|min-height:\s*44px|line-height:\s*44px/)
    expect(out.html).toContain(EMAIL_FONT_STACK)
  })

  it("carries a hidden preheader", () => {
    expect(out.html).toMatch(/display:\s*none[^>]*>the plan for saturday/)
  })

  it("has exactly one primary button", () => {
    expect(out.html.match(/data-email-button/g)?.length).toBe(1)
    const none = emailLayout({ preheader: "x", body: "<p>x</p>" })
    expect(none.html).not.toContain("data-email-button")
  })

  it("gives a plain-text version with the heading, body and button link", () => {
    expect(out.text).toContain("sign in to tinerary")
    expect(out.text).toContain("this button signs you in.")
    expect(out.text).toContain("sign in: https://www.tinerary.com/auth/confirm?x=1&y=2")
    expect(out.text).not.toMatch(/<[a-z]/i)
  })
})

describe("htmlToText", () => {
  it("keeps link targets, line breaks and decodes entities", () => {
    const t = htmlToText(`<style>p{}</style><p>hi alex,</p><p>see <a href="https://www.tinerary.com/p/x">the plan</a> &amp; go&nbsp;now</p><ul><li>one</li><li>two</li></ul>`)
    expect(t).toBe("hi alex,\n\nsee the plan (https://www.tinerary.com/p/x) & go now\n\n- one\n- two")
  })
})

describe("subjects and preheaders (one file, voice rules)", () => {
  const sample = { name: "Alex", title: "Austin Weekend", inviter: "Dana", days: 7, answer: "i'm in", when: "tomorrow", kind: "trip" }
  for (const type of Object.keys(EMAIL_COPY)) {
    it(`${type} follows the voice rules`, () => {
      const { subject, preheader: pre } = emailCopy(type as EmailType, sample)
      for (const s of [subject, pre]) {
        expect(s.length).toBeGreaterThan(0)
        expect(s).not.toContain("!")
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
        expect(s.toLowerCase()).not.toContain("itinerary")
        // Only what a user typed (the sample's names and title) may be capitalised.
        const withoutUserText = s.replace(/Alex|Austin Weekend|Dana/g, "")
        expect(withoutUserText).toBe(withoutUserText.toLowerCase())
      }
    })
  }
})

describe("every sender uses the new layout", () => {
  beforeEach(() => sendMock.mockClear())

  const senders: Record<string, () => Promise<unknown>> = {
    welcome: () => mail.sendWelcomeEmail("a@example.com", "Alex"),
    eventInvite: () =>
      mail.sendInviteEmail({
        recipientEmail: "a@example.com",
        inviterName: "Dana",
        trip: { id: "11111111-1111-1111-1111-111111111111", slug: "austin-weekend", title: "Austin Weekend", kind: "trip", location: "austin", start_date: "2027-03-01", end_date: "2027-03-03" },
        stops: ["tacos", "barton springs"],
      }),
    passwordReset: () => mail.sendPasswordResetEmail("a@example.com", `${EMAIL_ORIGIN}/auth/confirm?token_hash=tok&type=recovery`),
    signInLink: () => mail.sendSignInLinkEmail({ email: "a@example.com", tokenHash: "h", next: "/", reason: "first-plan" }),
    countdown: () => mail.sendCountdownReminderEmail({ email: "a@example.com", itineraryId: "11111111-1111-1111-1111-111111111111", name: "Alex", title: "Austin Weekend", kind: "trip", date: "monday, march 1, 2027", place: "austin", stops: [{ title: "tacos", time: "9:00 am" }], planUrl: `${EMAIL_ORIGIN}/p/austin-weekend`, printUrl: `${EMAIL_ORIGIN}/itinerary/11111111-1111-1111-1111-111111111111/print` }),
    whatsNew: () => mail.sendWhatsNewEmail({ email: "a@example.com", name: "Alex" }),
    signInAlert: () => mail.sendSignInAlertEmail({ email: "a@example.com", name: "Alex", revokeToken: "t", signInTime: "2026-12-11T16:00:00Z" }),
    deletionWarning: () => mail.sendAccountDeletionWarningEmail({ email: "a@example.com", name: "Alex", deletionDate: "2027-01-10", daysRemaining: 7 }),
    tripCancelled: () => mail.sendTripCancelledEmail({ email: "a@example.com", owner: "Dana", title: "Austin Weekend", kind: "trip" }),
    planChange: () => mail.sendPlanChangeReceiptEmail("a@example.com", "upgrade", "free", "basic", 49, null),
    summer: () => mail.sendSummerPlanningEmail({ email: "a@example.com", name: "Alex" }),
    eventPlanning: () => mail.sendEventPlanningEmail({ email: "a@example.com", name: "Alex" }),
    // story 44
    activityDigest: () => activity.sendActivityDigestEmail({ to: "a@example.com", itineraryId: "11111111-1111-1111-1111-111111111111", name: "Alex", title: "Austin Weekend", line: "3 people are in, 1 can't. 2 new comments.", url: `${EMAIL_ORIGIN}/p/austin-weekend` }),
    commentReply: () => activity.sendCommentReplyEmail({ to: "a@example.com", itineraryId: "11111111-1111-1111-1111-111111111111", commentId: "c1", name: "Alex", replierName: "Dana", title: "Austin Weekend", reply: "7pm works", url: `${EMAIL_ORIGIN}/p/austin-weekend` }),
  }

  for (const [name, send] of Object.entries(senders)) {
    it(`${name}: site look, plain text, preheader, tinerary.com /p/ links`, async () => {
      await send()
      expect(sendMock).toHaveBeenCalledTimes(1)
      const arg = sendMock.mock.calls[0][0]
      expectSiteLook(arg.html)
      expect(arg.html).toContain("data-email-layout")
      expect(arg.html).toMatch(/data-preheader[^>]*>[^<\s][^<]*</)
      expect(arg.text && arg.text.length).toBeGreaterThan(20)
      expect(arg.text).not.toMatch(/<[a-z]/i)
      expect(arg.subject).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(arg.subject).not.toContain("!")
      // trip links are the short /p/ link, marketing buttons go to /start
      expect(arg.html).not.toMatch(/\/event\/[0-9a-f-]{36}/)
      expect(arg.html).not.toMatch(/href="[^"]*\/create"/)
      // tinerary.com in production; CI sets NEXT_PUBLIC_APP_URL to another host
      for (const [, url] of arg.html.matchAll(/href="([^"]+)"/g)) {
        expect(url.startsWith(`${EMAIL_ORIGIN}/`) || url === "https://www.tinerary.com" || url.startsWith("mailto:"), url).toBe(true)
      }
    })
  }
})
