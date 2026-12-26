/**
 * Story 114: "send to the group chat". The words are written as a person
 * would send them, and the person can change them before they go.
 */
import { homeSections, needsAnswer, type HomePlan } from "@/lib/home"

export const GROUP_CHAT_LABEL = "send to the group chat"

/** From home, with no plan picked. */
export const HOME_MESSAGE = "found the thing for planning trips without the group chat dying: tinerary.com"

export type GroupChatSurface = "home" | "plan page"

/** The message for a plan: whoever made it says so, anyone else on it passes it on. */
export function groupChatMessage({ url, madeIt, answersOpen = true }: { url: string; madeIt: boolean; answersOpen?: boolean }): string {
  const opening = madeIt ? "ok i made the plan." : "this is the plan."
  // With answers turned off the page never asks, so the message doesn't either.
  if (!answersOpen) return `${opening} ${url}`
  return madeIt ? `${opening} tap this and say if you're in. no sign-up. ${url}` : `${opening} say if you're in. ${url}`
}

/**
 * The plans home can send, soonest first, then the ones with no date: their
 * own, and ones they answered whose link opens for other people. Nothing that
 * is over.
 */
export function groupChatPlans(plans: HomePlan[], today?: string): HomePlan[] {
  const { nextUp, cohosting, unanswered, answered, undated } = homeSections(plans, today)
  return [...(nextUp ? [nextUp] : []), ...cohosting, ...unanswered, ...answered, ...undated].filter(
    (plan) => plan.isOwner || (!needsAnswer(plan) && plan.isPublic),
  )
}

/**
 * A phone, where the share sheet lists the person's chats. Read from the
 * browser's name: a computer with a touch screen also reports a coarse
 * pointer and a share sheet.
 */
export function isPhone(userAgent: string): boolean {
  return /iPhone|iPod|Android.+Mobile/i.test(userAgent)
}
