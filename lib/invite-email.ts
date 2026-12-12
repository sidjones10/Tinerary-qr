/**
 * The invite email (story 42): one template for everyone the owner adds by
 * email, whether or not they have an account.
 *
 * It never asks for a sign-up. Each answer button opens the plan's own
 * shared link (story 83's ?share=1, so the answer bar shows) with the answer
 * picked (?rsvp=…); someone not signed in is then asked only for a first
 * name. No link carries the recipient's email address or goes through /auth.
 *
 * Kept apart from the sending so the words and links can be checked on
 * their own. The send lives in lib/email-notifications.ts (sendInviteEmail).
 */
import { escapeHtml } from "@/lib/sanitize"
import { tripDateLabel } from "@/lib/trip-dates"
import { tripShareUrl, type TripRef } from "@/lib/trip-link"
import { isTripKind, tripNoun } from "@/lib/trip-type"
import { NO_NAME } from "@/lib/display-name"
import { BRAND_INK } from "@/lib/brand"
import { emailCard, emailLayout, EMAIL_HEADING_STACK } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { tripTimeZone } from "@/lib/stop-times"
import { buildTripDays } from "@/lib/trip-days"

export interface InviteTrip extends TripRef {
  title: string
  kind?: string | null
  location?: string | null
  start_date?: string | null
  end_date?: string | null
  date_tbd?: boolean | null
}

export interface InviteEmail {
  subject: string
  preheader: string
  /** The whole email, in the shared layout (story 41). */
  html: string
  text: string
  links: { going: string; maybe: string; cant: string; plan: string }
}

/** How many stops the email lists. */
export const INVITE_STOPS = 3

export function buildInviteEmail(input: {
  inviterName?: string | null
  trip: InviteTrip
  /** Stop names in plan order; only the first three are shown. */
  stops?: string[]
  /** Site origin, e.g. https://www.tinerary.com */
  origin: string
  /** Accepted so callers can pass it; never written into the email. */
  recipientEmail?: string
}): InviteEmail {
  const { trip, origin } = input
  const inviter = (input.inviterName ?? "").trim() || NO_NAME
  const title = trip.title
  const noun = tripNoun(isTripKind(trip.kind, trip.start_date, trip.end_date))
  // The site shows dates in lowercase (its CSS does it); an email has to do it here.
  const when = tripDateLabel(trip.start_date, trip.end_date, trip.date_tbd).toLowerCase()
  const place = (trip.location ?? "").trim()
  const stops = (input.stops ?? []).map((s) => (s ?? "").trim()).filter(Boolean).slice(0, INVITE_STOPS)

  const plan = tripShareUrl(trip, origin)
  // The share link has no query string; the readable fallback has ?share=1.
  const join = plan.includes("?") ? "&" : "?"
  const links = {
    going: `${plan}${join}rsvp=accept`,
    maybe: `${plan}${join}rsvp=tentative`,
    cant: `${plan}${join}rsvp=decline`,
    plan,
  }

  const { subject } = emailCopy("event_invite", { inviter, title })
  const preheader = [noun, when, place].filter(Boolean).join(" · ")

  const e = escapeHtml
  const answer = (href: string, label: string) =>
    `<td align="center" width="33%" style="padding:4px;">` +
    `<a href="${e(href)}" class="em-btn" data-answer style="display:block;min-height:44px;line-height:44px;padding:0 8px;border:2px solid ${BRAND_INK};border-radius:9999px;background-color:#ffffff;color:${BRAND_INK};font-family:${EMAIL_HEADING_STACK};font-size:16px;font-weight:700;text-decoration:none;">${label}</a>` +
    `</td>`

  const details = emailCard(
    [`<strong>${noun}</strong>`, e(when), place ? e(place) : ""].filter(Boolean).join("<br>"),
  )
  const stopList = stops.length ? `<ol>${stops.map((s) => `<li>${e(s)}</li>`).join("")}</ol>` : ""

  const body = `
    <p style="font-size:20px;line-height:1.3;font-weight:700;">${e(title)}</p>
    ${details}
    ${stopList}
    <h2>are you in?</h2>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;"><tr>
      ${answer(links.going, "i’m in")}${answer(links.maybe, "maybe")}${answer(links.cant, "can’t")}
    </tr></table>
    <p>no sign-up. just a first name.</p>
    <p><a href="${e(links.plan)}">see the full plan</a></p>`

  const rendered = emailLayout({ preheader, heading: `${inviter} invited you to`, body })

  // The plain-text version, written out so every link sits beside its words.
  const text = [
    `${inviter} invited you to`,
    title,
    "",
    noun,
    when,
    ...(place ? [place] : []),
    ...(stops.length ? ["", ...stops.map((s, i) => `${i + 1}. ${s}`)] : []),
    "",
    "are you in?",
    `i’m in: ${links.going}`,
    `maybe: ${links.maybe}`,
    `can’t: ${links.cant}`,
    "no sign-up. just a first name.",
    "",
    `see the full plan: ${links.plan}`,
  ].join("\n")

  const html = rendered.html
  return { subject, preheader, html, text, links }
}

/**
 * The names of the plan's first stops, in the order the plan shows them:
 * by day, then by time. Takes the itinerary row and its activities as read.
 */
export function firstStopNames(
  row: { kind?: string | null; start_date?: string | null; end_date?: string | null; timezone?: string | null },
  activities: any[] | null | undefined,
  count: number = INVITE_STOPS,
): string[] {
  const isTrip = isTripKind(row.kind, row.start_date, row.end_date)
  return buildTripDays(activities, isTrip, row.start_date ?? null, tripTimeZone(row))
    .flatMap((day) => day.activities.map((stop: { title?: string | null }) => (stop.title ?? "").trim()))
    .filter(Boolean)
    .slice(0, count)
}

/** The sample plan the admin preview and test send show. */
export const SAMPLE_INVITE = {
  inviterName: "maya",
  trip: {
    id: "00000000-0000-4000-8000-000000000042",
    slug: "weekend-in-barcelona",
    title: "weekend in barcelona",
    kind: "trip",
    location: "barcelona",
    start_date: "2027-03-12",
    end_date: "2027-03-14",
    date_tbd: false,
  },
  stops: ["la boqueria", "sagrada família", "bunkers del carmel"],
} satisfies { inviterName: string; trip: InviteTrip; stops: string[] }
