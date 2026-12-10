/**
 * The start-something flow: trip or event → starter → editable plan.
 * Pure helpers live here so the screens stay thin and the rules are testable.
 */

/** What the person is starting. "plan" is the internal name for an event and is stored as the existing `event` type. */
export type StartKind = "trip" | "plan"

export interface Starter {
  slug: string
  name: string
  description: string
  stops: string[]
  /** What this starter is for. Step 2 only offers starters of the chosen type. */
  kind: StartKind
}

export interface PlanStop {
  id: string
  name: string
}

export interface PlanDraft {
  kind: StartKind
  title: string
  /** yyyy-mm-dd, or "" when no date has been chosen. */
  date: string
  place: string
  stops: PlanStop[]
  /** The starter this draft was built from, so reloading does not rebuild it. */
  starter: string | null
}

export const DRAFT_STORAGE_KEY = "tinerary.start.draft"

export function parseKind(value: string | null | undefined): StartKind {
  return value === "trip" ? "trip" : "plan"
}

/** The type in the URL, or null when it names none: the screen then has to ask. */
export function chosenKind(value: string | null | undefined): StartKind | null {
  return value === "trip" || value === "plan" ? value : null
}

export function storedKind(kind: StartKind): "trip" | "event" {
  return kind === "trip" ? "trip" : "event"
}

let counter = 0
export function newStopId(): string {
  counter += 1
  return `s${Date.now().toString(36)}${counter}`
}

export function draftFromStarter(chosen: StartKind, starter: Starter | null): PlanDraft {
  // A starter knows what it is; from scratch, the type is the one chosen.
  const kind = starter ? starter.kind : chosen
  return {
    kind,
    title: starter ? starter.name : kind === "trip" ? "untitled trip" : "untitled event",
    date: "",
    place: "",
    stops: starter ? starter.stops.map((name) => ({ id: newStopId(), name })) : [],
    starter: starter ? starter.slug : null,
  }
}

/** Swap a stop with its neighbour. Out-of-range moves return the list unchanged. */
export function moveStop(stops: PlanStop[], index: number, by: -1 | 1): PlanStop[] {
  const target = index + by
  if (index < 0 || index >= stops.length || target < 0 || target >= stops.length) return stops
  const next = stops.slice()
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export function stopCountText(count: number): string {
  return count === 1 ? "1 stop" : `${count} stops`
}

/** Stops that will actually be saved: named ones, trimmed. */
export function namedStops(stops: PlanStop[]): string[] {
  return stops.map((s) => s.name.trim()).filter(Boolean)
}

/** A plan can be sent once it has a title and at least one named stop. */
export function canSend(draft: Pick<PlanDraft, "title" | "stops">): boolean {
  return draft.stops.length > 0 && namedStops(draft.stops).length > 0 && draft.title.trim().length > 0
}

export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

export function isValidDraft(value: unknown): value is PlanDraft {
  if (!value || typeof value !== "object") return false
  const d = value as Record<string, unknown>
  return (
    (d.kind === "trip" || d.kind === "plan") &&
    typeof d.title === "string" &&
    typeof d.date === "string" &&
    typeof d.place === "string" &&
    Array.isArray(d.stops) &&
    d.stops.every((s: any) => s && typeof s.id === "string" && typeof s.name === "string")
  )
}

export function loadDraft(): PlanDraft | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return isValidDraft(parsed) ? { ...parsed, starter: parsed.starter ?? null } : null
  } catch {
    return null
  }
}

export function saveDraft(draft: PlanDraft): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Storage can be unavailable (private mode); the draft then lives in memory only.
  }
}

export function clearDraft(): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}

export function pickHref(kind: StartKind): string {
  return `/start/pick?type=${kind}`
}

export function planHref(kind: StartKind, starter?: string | null): string {
  return starter ? `/start/plan?type=${kind}&starter=${encodeURIComponent(starter)}` : `/start/plan?type=${kind}`
}

// ── Getting in and out of the flow ──────────────────────────────────────────

/** The one way in to creating anything. */
export const START_HREF = "/start"

const RETURN_STORAGE_KEY = "tinerary:start-return"

/**
 * A place "close" may send someone back to: a path on this site that is not
 * part of the flow itself, the sign-in pages, or the old create page.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null
  const path = value.split(/[?#]/)[0]
  for (const blocked of ["/start", "/auth", "/create"]) {
    if (path === blocked || path.startsWith(`${blocked}/`)) return null
  }
  return value
}

/** Remember the page someone was on when they chose to start something. */
export function rememberStartReturn(): void {
  if (typeof window === "undefined") return
  try {
    const here = safeReturnPath(window.location.pathname + window.location.search)
    if (here) window.sessionStorage.setItem(RETURN_STORAGE_KEY, here)
  } catch {
    // Storage unavailable: close falls back to the home page.
  }
}

/** Where "close" goes: back to the remembered page, or home. */
export function startReturnPath(): string {
  if (typeof window === "undefined") return "/"
  try {
    return safeReturnPath(window.sessionStorage.getItem(RETURN_STORAGE_KEY)) ?? "/"
  } catch {
    return "/"
  }
}

/** Whether /create should hand over to /start: only an existing draft stays. */
export function createRedirectsToStart(pathname: string, draftId: string | null | undefined): boolean {
  const path = pathname.replace(/\/+$/, "")
  return path === "/create" && !draftId
}
