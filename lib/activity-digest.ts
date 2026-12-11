// Story 44: answers and comments on a plan go out as one evening email per
// plan per day, not one email each. Likes and follows send no email at all.
// A direct reply to someone's comment may be emailed at once, at most once an
// hour per thread (claim_comment_reply_email, migration 122).
//
// The pure parts live here so they can be tested without a database or a mail
// provider. lib/server/activity-digest.ts wires them to Supabase and Resend.

import { chosenTimeZone, TIME_ZONE_CHOICES } from "@/lib/device-defaults"
import { dateInTimeZone, isValidTimeZone } from "@/lib/timezone"
import { tripUrl } from "@/lib/trip-link"

/** Most people using the app are in central time; used when nothing better is known. */
export const DIGEST_DEFAULT_TIME_ZONE = "America/Chicago"

export interface DigestCounts {
  going: number
  maybe: number
  cant: number
  comments: number
}

/** One plan's day, as activity_digest_items() returns it. */
export interface DigestItem extends DigestCounts {
  itineraryId: string
  ownerId: string
  title: string | null
  slug: string | null
  timezone: string | null
  windowStart: string
}

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`)

/**
 * The digest in one line: "3 people are in, 1 can't. 2 new comments."
 * Null on a day with nothing to say.
 */
export function digestLine({ going, maybe, cant, comments }: DigestCounts): string | null {
  const answers: string[] = []
  if (going > 0) answers.push(`${people(going)} ${going === 1 ? "is" : "are"} in`)
  if (maybe > 0) answers.push(answers.length ? `${maybe} maybe` : `${people(maybe)} said maybe`)
  if (cant > 0) answers.push(answers.length ? `${cant} can't` : `${people(cant)} can't make it`)

  const sentences: string[] = []
  if (answers.length) sentences.push(`${answers.join(", ")}.`)
  if (comments > 0) sentences.push(`${comments} new comment${comments === 1 ? "" : "s"}.`)
  return sentences.length ? sentences.join(" ") : null
}

export interface EmailPrefs {
  email: boolean
  dailyDigest: boolean
  commentReplies: boolean
}

/**
 * Which activity emails a person gets. Both are on until switched off; the
 * "email" switch turns every one of them off.
 */
export function emailPrefs(stored: Record<string, unknown> | null | undefined): EmailPrefs {
  const email = stored?.email !== false
  return {
    email,
    dailyDigest: email && stored?.dailyDigest !== false,
    commentReplies: email && stored?.commentReplies !== false,
  }
}

/** The zone the owner's "today" is counted in: the one they picked, else the plan's, else central. */
export function digestTimeZone(languagePrefs: Record<string, unknown> | null | undefined, planTimeZone: string | null | undefined): string {
  const picked = chosenTimeZone(languagePrefs)
  if (picked) return TIME_ZONE_CHOICES[picked]
  if (isValidTimeZone(planTimeZone)) return planTimeZone
  return DIGEST_DEFAULT_TIME_ZONE
}

/** Who a new comment should be emailed to at once: the author of the comment it replies to, if that's someone else. */
export function replyRecipient(comment: { userId: string; parentAuthorId: string | null }): string | null {
  if (!comment.parentAuthorId || comment.parentAuthorId === comment.userId) return null
  return comment.parentAuthorId
}

export interface DigestOwner {
  email: string | null
  name: string | null
  notificationPrefs: Record<string, unknown> | null
  languagePrefs: Record<string, unknown> | null
}

export interface DigestSend {
  to: string
  userId: string
  itineraryId: string
  name: string | null
  title: string
  line: string
  url: string
}

export interface DigestDeps {
  items(until: Date): Promise<DigestItem[]>
  owner(userId: string): Promise<DigestOwner | null>
  isSuppressed(email: string): Promise<boolean>
  claim(c: {
    itineraryId: string
    userId: string
    localDate: string
    windowStart: string
    windowEnd: string
    summary: DigestCounts
  }): Promise<boolean>
  release(itineraryId: string, localDate: string): Promise<void>
  send(p: DigestSend): Promise<{ success: boolean; error?: string }>
}

export interface DigestResult {
  plans: number
  sent: number
  skipped: number
  failed: number
}

/**
 * Sends today's digests: one email per plan that had answers or comments
 * since its last digest. Safe to run more than once a day; a plan that
 * already had its digest today is skipped.
 */
export async function runActivityDigest(deps: DigestDeps, now: Date, origin = "https://www.tinerary.com"): Promise<DigestResult> {
  const result: DigestResult = { plans: 0, sent: 0, skipped: 0, failed: 0 }
  const items = await deps.items(now)
  const owners = new Map<string, DigestOwner | null>()

  for (const item of items) {
    result.plans++
    const line = digestLine(item)
    if (!line) {
      result.skipped++
      continue
    }

    if (!owners.has(item.ownerId)) owners.set(item.ownerId, await deps.owner(item.ownerId))
    const owner = owners.get(item.ownerId)
    const prefs = emailPrefs(owner?.notificationPrefs)
    if (!owner?.email || !prefs.dailyDigest || (await deps.isSuppressed(owner.email))) {
      result.skipped++
      continue
    }

    const localDate = dateInTimeZone(now, digestTimeZone(owner.languagePrefs, item.timezone))
    const claimed = await deps.claim({
      itineraryId: item.itineraryId,
      userId: item.ownerId,
      localDate,
      windowStart: item.windowStart,
      windowEnd: now.toISOString(),
      summary: { going: item.going, maybe: item.maybe, cant: item.cant, comments: item.comments },
    })
    if (!claimed) {
      result.skipped++
      continue
    }

    const sent = await deps.send({
      to: owner.email,
      userId: item.ownerId,
      itineraryId: item.itineraryId,
      name: owner.name,
      title: item.title?.trim() || "your plan",
      line,
      url: tripUrl({ id: item.itineraryId, slug: item.slug }, origin),
    })
    if (sent.success) {
      result.sent++
    } else {
      result.failed++
      await deps.release(item.itineraryId, localDate)
    }
  }
  return result
}
