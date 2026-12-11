// Story 43: one reminder per trip or event, and one push per stop.
// Pure helpers, safe to import anywhere; the Supabase work is in reminder-service.ts.

import { chosenTimeZone, TIME_ZONE_CHOICES } from "@/lib/device-defaults"
import { getReminderTypeForTime } from "@/lib/reminder-utils"
import { dateInTimeZone, resolveTimeZone } from "@/lib/timezone"

/** The day-before reminder goes out at 9am on the recipient's clock. */
export const DAY_BEFORE_HOUR = 9

/** The only per-stop alert: a push 20 minutes before a stop with a real time. */
export const STOP_PUSH_TYPE = "20_minutes" as const

/** Answers as itinerary_invitations stores them: "i'm in", "maybe", "can't", not answered. */
export type AnswerStatus = "accepted" | "tentative" | "declined" | "pending" | string

export interface Answer {
  invitee_id: string | null
  status: AnswerStatus | null
}

/**
 * The zone the reminder is timed in: the one the person picked in settings,
 * else the plan's own zone. "automatic" is never stored (the device's zone is
 * only known in the browser), so the plan's zone stands in for it.
 */
export function recipientTimeZone(languagePrefs: Record<string, unknown> | null | undefined, planTimeZone: string | null | undefined): string {
  const picked = chosenTimeZone(languagePrefs)
  return picked ? TIME_ZONE_CHOICES[picked] : resolveTimeZone(planTimeZone)
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})/

function dayBefore(startDate: string): string | null {
  const match = DATE.exec(startDate)
  if (!match) return null
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1))
  return d.toISOString().slice(0, 10)
}

function hourIn(instant: Date, timeZone: string): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" })
    .formatToParts(instant)
    .find((p) => p.type === "hour")?.value
  return Number(hour)
}

/**
 * Whether the day-before reminder is due for someone in `timeZone`: it is the
 * calendar day before the plan's start date on their clock, and 9am or later.
 * A plan with no date never gets one. The send is recorded, so a cron that
 * runs every minute sends it once, at the first run from 9am.
 */
export function isDayBeforeReminderDue(startDate: string | null | undefined, timeZone: string, now: Date = new Date()): boolean {
  if (!startDate) return false
  const eve = dayBefore(startDate)
  if (!eve) return false
  const zone = resolveTimeZone(timeZone)
  return dateInTimeZone(now, zone) === eve && hourIn(now, zone) >= DAY_BEFORE_HOUR
}

/** Who gets the day-before reminder: the owner and everyone who answered "i'm in" or "maybe". */
export function dayBeforeRecipients(ownerId: string, answers: Answer[] | null | undefined): string[] {
  return recipients(ownerId, answers, ["accepted", "tentative"])
}

/** Who gets the 20-minute push for a stop: the owner and everyone who answered "i'm in". */
export function stopPushRecipients(ownerId: string, answers: Answer[] | null | undefined): string[] {
  return recipients(ownerId, answers, ["accepted"])
}

function recipients(ownerId: string, answers: Answer[] | null | undefined, statuses: string[]): string[] {
  const ids = new Set<string>([ownerId])
  for (const a of answers ?? []) {
    if (a.invitee_id && a.status && statuses.includes(a.status)) ids.add(a.invitee_id)
  }
  return [...ids]
}

/** Whether a stop starting in `millisUntilStart` is due its one push now. */
export function isStopPushDue(millisUntilStart: number): boolean {
  return getReminderTypeForTime(millisUntilStart) === STOP_PUSH_TYPE
}

/** "saturday, december 12" for a calendar date, with the year when it is not this year. Never shifted by a time zone. */
export function calendarDateText(startDate: string, now: Date = new Date()): string {
  const match = DATE.exec(startDate)
  if (!match) return ""
  const year = Number(match[1])
  const d = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3]), 12))
  return d
    .toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      ...(year !== now.getUTCFullYear() ? { year: "numeric" } : {}),
      timeZone: "UTC",
    })
    .toLowerCase()
}
