import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  REVOKE_LINK_DAYS,
  cancelledEmail,
  deletionWarningEmail,
  emailFirstName,
  passwordResetEmail,
  revokeLinkUsable,
  signInAlertEmail,
  signInTimeText,
} from "@/lib/emails/account-security"

const read = (p: string) => readFileSync(p, "utf8")

// What a reader sees: the html with tags and entities stripped, or the text part.
const visible = (html: string) =>
  html
    .replace(/<head>[\s\S]*?<\/head>/g, "")
    .replace(/<div data-preheader[\s\S]*?<\/div>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&rsquo;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&middot;/g, "·")
    .replace(/\s+/g, " ")
    .trim()

const noShouting = (s: string) => expect(s).toBe(s.toLowerCase())

describe("story 45: password reset", () => {
  const email = passwordResetEmail("https://www.tinerary.com/auth/confirm?token_hash=abc&type=recovery")

  it("says reset your password, that the link lasts an hour, and to ignore it if you didn't ask", () => {
    expect(email.subject).toBe("reset your password")
    const seen = visible(email.html)
    expect(seen).toMatch(/reset your password/)
    expect(seen).toMatch(/this link expires in 1 hour/)
    expect(seen).toMatch(/if you didn't ask for this, ignore it/)
    expect(email.text).toMatch(/this link expires in 1 hour/)
    expect(email.text).toMatch(/if you didn't ask for this, ignore it/)
    expect(email.text).toContain("https://www.tinerary.com/auth/confirm?token_hash=abc&type=recovery")
  })

  it("is lowercase, with no exclamation marks", () => {
    noShouting(email.subject)
    noShouting(visible(email.html).replace(/https?:\S+/g, ""))
    expect(visible(email.html)).not.toMatch(/!/)
  })

  it("is the email people actually get: the reset routes send it, not supabase's own template", () => {
    const route = read("app/api/auth/reset-password/route.ts")
    expect(route).not.toMatch(/resetPasswordForEmail/)
    expect(route).toMatch(/sendPasswordReset/)
    expect(read("app/api/auth/revoke-sessions/route.ts")).not.toMatch(/resetPasswordForEmail/)
    expect(read("components/email-auth-form.tsx")).not.toMatch(/resetPasswordForEmail/)
  })

  it("opens through /auth/confirm as a recovery link, which lands on the new-password page", () => {
    const confirm = read("app/auth/confirm/route.ts")
    expect(confirm).toMatch(/type: "recovery"/)
    expect(confirm).toMatch(/\/auth\/reset-password/)
  })
})

describe("story 45: new sign-in", () => {
  const when = new Date("2026-12-11T21:05:00Z")

  it("shows the time in the person's own zone, not utc", () => {
    expect(signInTimeText(when, "America/Chicago")).toBe("friday, december 11, 2026 at 3:05 pm central time")
    expect(signInTimeText(when, "America/New_York")).toBe("friday, december 11, 2026 at 4:05 pm eastern time")
    expect(signInTimeText(when, "Asia/Tokyo")).toMatch(/^saturday, december 12, 2026 at 6:05 am/)
  })

  it("says utc out loud when it has no zone for the person", () => {
    expect(signInTimeText(when, null)).toBe("friday, december 11, 2026 at 9:05 pm utc")
    expect(signInTimeText(when, "not/a-zone")).toBe("friday, december 11, 2026 at 9:05 pm utc")
  })

  const email = signInAlertEmail({
    name: "Maya Lopez",
    device: "iPhone",
    ipAddress: "1.2.3.4",
    when,
    timeZone: "America/Chicago",
    notMeUrl: "https://www.tinerary.com/auth/not-me?token=t",
  })

  it("keeps the device, the time, and the that-wasn't-me button", () => {
    const seen = visible(email.html)
    expect(seen).toMatch(/iphone/)
    expect(seen).toMatch(/3:05 pm central time/)
    expect(seen).toMatch(/that wasn't me, sign out everywhere/)
    expect(email.html).toContain('href="https://www.tinerary.com/auth/not-me?token=t"')
    expect(email.text).toMatch(/that wasn't me, sign out everywhere: https:\/\/www\.tinerary\.com\/auth\/not-me\?token=t/)
  })

  it("greets by first name only, and never by an email handle", () => {
    expect(visible(email.html)).toMatch(/^.*hi maya,/)
    expect(visible(email.html)).not.toMatch(/lopez/)
    expect(emailFirstName("maya.lopez@utsa.edu")).toBeNull()
    expect(emailFirstName("  ")).toBeNull()
    expect(emailFirstName("Dani")).toBe("dani")
  })

  it("is lowercase", () => {
    noShouting(email.subject)
    noShouting(visible(email.html).replace(/https?:\S+/g, ""))
  })

  it("points to resetting the password when there is no sign-out link", () => {
    const noLink = signInAlertEmail({ name: "", device: "Mac", when, timeZone: null, notMeUrl: null })
    expect(visible(noLink.html)).toMatch(/reset your password/)
    expect(visible(noLink.html)).not.toMatch(/sign out everywhere/)
  })

  it("the sign-in form sends the device's zone, and the route uses it", () => {
    expect(read("app/api/auth/signin/route.ts")).toMatch(/emailTimeZone/)
    expect(read("components/email-auth-form.tsx")).toMatch(/timeZone/)
    expect(read("components/auth/sign-in-form.tsx")).toMatch(/timeZone/)
  })
})

describe("story 45: that wasn't me really signs out everywhere", () => {
  const route = read("app/api/auth/revoke-sessions/route.ts")

  it("does nothing on a plain GET, so a mail scanner opening the link can't lock someone out", () => {
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"))
    expect(get).not.toMatch(/updateUserById|update\(\{ revoked/)
    expect(get).toMatch(/\/auth\/not-me/)
  })

  it("ends every session by changing the password, which deletes all of them in supabase auth", () => {
    const post = route.slice(route.indexOf("export async function POST"))
    expect(post).toMatch(/updateUserById/)
    // The old call went to an endpoint supabase auth does not have.
    expect(route).not.toMatch(/\/auth\/v1\/admin\/users\/[^`]*\/sessions/)
  })

  it("does not say it worked when the password change failed", () => {
    const post = route.slice(route.indexOf("export async function POST"))
    expect(post).toMatch(/if \(updateErr\)[\s\S]{0,200}status: 500/)
  })

  it("sends the person a new-password email after", () => {
    expect(route).toMatch(/sendPasswordReset/)
  })

  it("only works for a while after the sign-in", () => {
    const now = new Date("2026-12-11T12:00:00Z")
    expect(revokeLinkUsable("2026-12-10T12:00:00Z", now)).toBe(true)
    const old = new Date(now.getTime() - (REVOKE_LINK_DAYS + 1) * 86_400_000).toISOString()
    expect(revokeLinkUsable(old, now)).toBe(false)
  })

  it("has a page with the button", () => {
    const page = read("app/auth/not-me/page.tsx")
    expect(page).toMatch(/sign out everywhere/)
    expect(page).toMatch(/method: "POST"/)
  })
})

describe("story 45: account deletion notice matches story 36", () => {
  const email = deletionWarningEmail({
    name: "maya",
    deletionDate: "2027-01-10T15:00:00Z",
    daysRemaining: 7,
    timeZone: "America/Chicago",
  })
  const seen = visible(email.html)

  it("says the date and that only keep my account cancels", () => {
    expect(email.subject).toBe("your tinerary account will be deleted in 7 days")
    expect(seen).toMatch(/sunday, january 10, 2027/)
    expect(seen).toMatch(/press "keep my account"/)
    expect(seen).toMatch(/signing in alone won't stop it/)
    expect(seen).not.toMatch(/just log in/)
    expect(email.html).toContain("/settings?section=account")
    expect(email.text).toMatch(/keep my account/)
  })

  it("is lowercase with no exclamation marks", () => {
    noShouting(email.subject)
    noShouting(seen.replace(/https?:\S+/g, ""))
    expect(seen).not.toMatch(/!/)
  })

  it("is sent with the person's chosen zone", () => {
    expect(read("app/api/cron/send-deletion-warnings/route.ts")).toMatch(/timeZone/)
  })
})

describe("story 45: [owner] cancelled [title]", () => {
  const trip = cancelledEmail({ owner: "Sam Reyes", title: "Lake Weekend", kind: "trip" })

  it("names who cancelled what, keeping the title as typed", () => {
    expect(trip.subject).toBe("sam cancelled Lake Weekend")
    expect(visible(trip.html)).toMatch(/sam cancelled Lake Weekend/)
    expect(visible(trip.html)).toMatch(/this trip is off/)
    expect(visible(cancelledEmail({ owner: null, title: "birthday", kind: "event" }).html)).toMatch(
      /someone cancelled birthday.*this event is off/,
    )
  })

  it("has no button to the page that's gone", () => {
    expect(trip.html.replace(/<head>[\s\S]*?<\/head>/, "")).not.toMatch(/data-email-button|cta-btn/)
    expect(trip.html).not.toMatch(/\/p\/|\/event\//)
    expect(trip.text).not.toMatch(/\/p\/|\/event\//)
  })

  it("escapes what people typed", () => {
    expect(cancelledEmail({ owner: "x", title: "<b>hi</b>", kind: "trip" }).html).not.toContain("<b>hi</b>")
  })

  it("goes out from the delete route, to the people the alert went to", () => {
    const route = read("app/api/trips/[id]/route.ts")
    expect(route).toMatch(/sendTripCancelledEmails/)
    expect(read("lib/server/trip-cancelled-emails.ts")).toMatch(/trip_cancelled/)
  })
})

describe("story 45: built on story 41's one layout", () => {
  it("uses emailLayout, not the old postcard shell", () => {
    const src = read("lib/emails/account-security.ts")
    expect(src).toMatch(/emailLayout\(/)
    expect(src).not.toMatch(/postcardEmail|masthead|cta-btn/)
    expect(passwordResetEmail("https://x.test").html).toMatch(/data-email-layout/)
  })

  it("subjects are listed with every other email's", () => {
    expect(read("lib/email/subjects.ts")).toMatch(/trip_cancelled/)
  })
})

describe("story 45: every one of these emails has a plain-text part", () => {
  const src = read("lib/email-notifications.ts")
  for (const fn of ["sendPasswordResetEmail", "sendSignInAlertEmail", "sendAccountDeletionWarningEmail", "sendTripCancelledEmail"]) {
    it(fn, () => {
      const start = src.indexOf(`export async function ${fn}`)
      expect(start).toBeGreaterThan(-1)
      const next = src.indexOf("\nexport ", start + 10)
      expect(src.slice(start, next > 0 ? next : undefined)).toMatch(/text: /)
    })
  }
})
