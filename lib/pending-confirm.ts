/**
 * Story 102: plans waiting for their maker to tap the emailed link.
 *
 * When an address that already has an account saves, steals or makes a plan
 * while signed out, nothing is attached to that account until the person
 * taps the link in the email. Until then the plan is held on this device
 * (and, for a new plan, on the server as a pending_plans row), for 7 days.
 * Home shows "1 plan waiting for you to confirm" until it is confirmed or
 * runs out.
 */

export const PENDING_DAYS = 7
const DAY_MS = 86_400_000
const KEY = "tinerary-waiting-to-confirm"

export interface WaitingInput {
  /** One entry per plan: "draft" for a new plan, the save or steal page for the rest. */
  key: string
  kind: "plan" | "save" | "steal"
  title: string
  email: string
  /** Where tapping "send the email again" asks from: the editor, or the save or steal page. */
  path: string
  /** "open" for "just save it". */
  then?: "open" | null
}

export interface Waiting extends WaitingInput {
  createdAt: number
  expiresAt: number
}

function read(): Waiting[] {
  if (typeof window === "undefined") return []
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "[]")
    return Array.isArray(raw) ? raw.filter((w) => w && typeof w.key === "string" && typeof w.expiresAt === "number") : []
  } catch {
    return []
  }
}

function write(list: Waiting[]) {
  if (typeof window === "undefined") return
  try {
    if (list.length) window.localStorage.setItem(KEY, JSON.stringify(list))
    else window.localStorage.removeItem(KEY)
  } catch {
    // Storage full or blocked: the email still works, home just won't remind.
  }
}

/** Keep (or replace) one waiting plan, for 7 days from now. */
export function addWaiting(entry: WaitingInput, now = Date.now()): void {
  const rest = read().filter((w) => w.key !== entry.key)
  write([...rest, { ...entry, createdAt: now, expiresAt: now + PENDING_DAYS * DAY_MS }])
}

/** What is still waiting; anything past its 7 days is forgotten. */
export function listWaiting(now = Date.now()): Waiting[] {
  const all = read()
  const live = all.filter((w) => w.expiresAt > now)
  if (live.length !== all.length) write(live)
  return live
}

/** Confirmed, or no longer wanted. */
export function forgetWaiting(key: string): void {
  write(read().filter((w) => w.key !== key))
}

/** Everything waiting for one address: it is signed in here now, so the link has been tapped. */
export function forgetWaitingFor(email: string): void {
  const address = email.trim().toLowerCase()
  write(read().filter((w) => w.email !== address))
}

export function waitingText(count: number): string {
  return `${count} ${count === 1 ? "plan" : "plans"} waiting for you to confirm`
}
