/**
 * Story 42: the invite email never asks for a sign-up.
 *
 * One invite template for everyone, account or not. Its answer buttons open
 * the plan's own shared link (story 83's ?share=1) with the answer picked,
 * and no link carries the recipient's email address or goes through /auth.
 */
import { describe, it, expect } from "vitest"
import * as fs from "fs"
import * as path from "path"
import { buildInviteEmail } from "@/lib/invite-email"

const origin = "https://www.tinerary.com"

const trip = {
  id: "7d3c2b1a-0000-4000-8000-000000000001",
  slug: "3f0c9a7b1e2d4c5f8a6b0c1d2e3f4a5b",
  title: "Maya's 30th <in> NOLA",
  kind: "trip",
  location: "new orleans",
  start_date: "2027-02-04",
  end_date: "2027-02-06",
  date_tbd: false,
}

const stops = ["café du monde", "frenchmen st", "swamp tour", "the fourth one"]

function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"))
}

describe("invite email (story 42)", () => {
  const email = buildInviteEmail({ inviterName: "maya", trip, stops, origin, recipientEmail: "friend@example.com" })

  it("has the subject '[name] invited you to [title]', title as typed", () => {
    expect(email.subject).toBe("maya invited you to Maya's 30th <in> NOLA")
  })

  it("never asks anyone to sign up or join", () => {
    for (const body of [email.html, email.text]) {
      expect(body.toLowerCase()).not.toMatch(/sign up for|join &amp; rsvp|join & rsvp|create an account|\/auth/)
    }
  })

  it("has three answer buttons that open the shared link with the answer picked", () => {
    const share = `${origin}/p/${trip.slug}?share=1`
    expect(email.links).toEqual({
      going: `${share}&rsvp=accept`,
      maybe: `${share}&rsvp=tentative`,
      cant: `${share}&rsvp=decline`,
      plan: share,
    })
    const links = hrefs(email.html)
    expect(links).toContain(email.links.going)
    expect(links).toContain(email.links.maybe)
    expect(links).toContain(email.links.cant)
    expect(links).toContain(email.links.plan)
    expect(email.html).toContain(">i’m in<")
    expect(email.html).toContain(">maybe<")
    expect(email.html).toContain(">can’t<")
    expect(email.html).toContain(">see the full plan<")
  })

  it("no link carries an email address or goes through /auth", () => {
    for (const link of hrefs(email.html)) {
      expect(link).not.toMatch(/@|%40|email=/i)
      expect(new URL(link).pathname.startsWith("/auth")).toBe(false)
    }
    expect(email.text).not.toContain("friend@example.com")
    expect(email.html).not.toContain("friend@example.com")
  })

  it("shows who invited you, title, type, dates, place and only the first three stops", () => {
    expect(email.html).toContain("maya")
    expect(email.html).toContain("Maya&#39;s 30th &lt;in&gt; NOLA")
    expect(email.html).not.toContain("<in>")
    expect(email.html).toContain(">trip<")
    expect(email.html).toContain("feb 4 – 6, 2027")
    expect(email.html).toContain("new orleans")
    expect(email.html).toContain("café du monde")
    expect(email.html).toContain("swamp tour")
    expect(email.html).not.toContain("the fourth one")
    expect(email.text).toContain("swamp tour")
    expect(email.text).not.toContain("the fourth one")
  })

  it("says 'no date yet' when there is no date, and 'event' for an event", () => {
    const e = buildInviteEmail({
      inviterName: "jess",
      trip: { ...trip, kind: "event", start_date: null, end_date: null, date_tbd: true, location: null },
      stops: [],
      origin,
    })
    expect(e.html).toContain("no date yet")
    expect(e.html).toContain(">event<")
    expect(e.text).toContain("no date yet")
  })

  it("uses lowercase interface words, no exclamation marks, no emoji", () => {
    const own = email.text.replace(trip.title, "").replace(/https?:\S+/g, "")
    expect(own).toBe(own.toLowerCase())
    expect(own).not.toContain("!")
    expect(own).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it("falls back to 'someone' and the /event address when the name or slug is missing", () => {
    const e = buildInviteEmail({ inviterName: "", trip: { ...trip, slug: null }, stops, origin })
    expect(e.subject).toBe(`someone invited you to ${trip.title}`)
    expect(e.links.going).toBe(`${origin}/event/${trip.id}?share=1&rsvp=accept`)
  })
})

describe("invite sending (story 42)", () => {
  const root = path.resolve(__dirname, "..")
  const route = fs.readFileSync(path.join(root, "app/api/invitations/send/route.ts"), "utf8")
  const notifications = fs.readFileSync(path.join(root, "lib/email-notifications.ts"), "utf8")

  it("has one invite template: the old non-member one is gone", () => {
    expect(notifications).not.toMatch(/export async function sendInvitationEmail\b/)
    expect(notifications).not.toMatch(/export async function sendEventInviteEmail\b/)
    expect(notifications).toMatch(/export async function sendInviteEmail\b/)
    expect(route).not.toMatch(/sendInvitationEmail|sendEventInviteEmail/)
  })

  it("no invite link is built with /auth, an email address or a phone number", () => {
    for (const source of [route, notifications]) {
      expect(source).not.toMatch(/\/auth\?invite/)
      expect(source).not.toMatch(/[?&](email|phone)=\$\{/)
    }
  })
})
