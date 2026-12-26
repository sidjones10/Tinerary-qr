/**
 * Story 118: the email someone gets when they are made a co-host by address.
 * One line, and the plan's own share link. It is the same whether or not the
 * address has an account. The send lives in lib/email-notifications.ts.
 */
import { COHOST_COPY, COHOST_PARAM, cohostLine } from "@/lib/cohosts"
import { NO_NAME } from "@/lib/display-name"
import { emailLayout } from "@/lib/email/layout"
import { emailCopy } from "@/lib/email/subjects"
import { escapeHtml } from "@/lib/sanitize"
import { tripShareUrl, type TripRef } from "@/lib/trip-link"

export function buildCohostEmail(input: { ownerName?: string | null; trip: TripRef & { title: string }; origin: string }) {
  const owner = (input.ownerName ?? "").trim() || NO_NAME
  const plan = tripShareUrl(input.trip, input.origin)
  const url = `${plan}${plan.includes("?") ? "&" : "?"}${COHOST_PARAM}=1`
  const { subject, preheader } = emailCopy("cohost_added", { inviter: owner, title: input.trip.title })
  const { html, text } = emailLayout({
    preheader,
    heading: input.trip.title,
    body: `<p>${escapeHtml(cohostLine(owner))}</p>`,
    button: { label: COHOST_COPY.signIn, url },
  })
  return { subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), html, text, url }
}
