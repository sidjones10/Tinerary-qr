/**
 * Story 66: cover media, the photos an owner picks on purpose for discover.
 *
 * Pure, so the discover card, the owner's cover page and the tests all agree
 * on what a card shows and what the words say. The rules that guard the data
 * (owner only, up to 3 photos or 1 video, hidden while reported) live in the
 * database: supabase/migrations/125_cover_media.sql.
 */

export const COVER_BUCKET = "cover-media"
export const MAX_COVER_PHOTOS = 3
/** Photos are resized in the browser before upload: longest side at most this. */
export const MAX_COVER_EDGE = 2000

export type CoverKind = "photo" | "video"

export interface CoverMedia {
  url: string
  kind: CoverKind
  poster?: string | null
}

/** A row of itinerary_cover_media as the discover query reads it. */
export interface CoverMediaRow {
  itinerary_id: string
  kind?: string | null
  url: string
  poster_url?: string | null
  position?: number | null
  under_review?: boolean | null
}

/**
 * Rows grouped by trip, in the owner's order. Media under review is left out,
 * and so is video until phase two plays it: a card never gets a panel it
 * cannot show. At most three per trip.
 */
export function groupCoverMedia(rows: CoverMediaRow[]): Map<string, CoverMedia[]> {
  const out = new Map<string, CoverMedia[]>()
  const sorted = [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  for (const row of sorted) {
    if (!row?.itinerary_id || !row.url || row.under_review) continue
    if ((row.kind ?? "photo") !== "photo") continue
    const list = out.get(row.itinerary_id) ?? []
    if (list.length >= MAX_COVER_PHOTOS) continue
    list.push({ url: row.url, kind: "photo", poster: row.poster_url ?? null })
    out.set(row.itinerary_id, list)
  }
  return out
}

export type CoverPanel = { type: "media"; media: CoverMedia; index: number; label: string } | { type: "plan"; index: number; label: string }

/**
 * What a card shows, left to right: each photo, then the plan. A card with no
 * cover media has one panel, the plan.
 */
export function coverPanels(media: CoverMedia[] | null | undefined, kind: "trip" | "event"): CoverPanel[] {
  const list = (media ?? []).slice(0, MAX_COVER_PHOTOS)
  const panels: CoverPanel[] = list.map((m, i) => ({ type: "media", media: m, index: i, label: `photo ${i + 1} of ${list.length}` }))
  panels.push({ type: "plan", index: list.length, label: `the ${kind}` })
  return panels
}

/** Which panel is on screen, from how far the row has scrolled. */
export function panelAt(scrollLeft: number, width: number, count: number): number {
  if (!(width > 0) || count <= 0) return 0
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / width)))
}

/** Story 87: where you are in a card's panels, "2 of 4". */
export function panelCount(index: number, count: number): string {
  return `${index + 1} of ${count}`
}

/**
 * Story 87: the panel a mouse drag lands on. `dx` is how far the pointer moved
 * (negative is left, towards the next panel). A drag of a fifth of the card or
 * more moves on; a long one can move further. Never past the first or the last.
 */
export function dragTarget(from: number, dx: number, width: number, count: number): number {
  if (!(width > 0) || count <= 0) return 0
  const moved = -dx / width
  const steps = Math.abs(moved) < 0.2 ? 0 : Math.sign(moved) * Math.max(1, Math.round(Math.abs(moved)))
  return Math.min(count - 1, Math.max(0, from + steps))
}

/** The new size of a photo so its longest side is at most `max`. Never enlarges. */
export function fitWithin(width: number, height: number, max = MAX_COVER_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (!(longest > max)) return { width: Math.round(width), height: Math.round(height) }
  const scale = max / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** Move one item up (-1) or down (+1). Out of range leaves the list as it is. */
export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** Where an uploaded file goes: the trip's own folder, which the storage rules tie to its owner. */
export function coverPath(itineraryId: string, fileId: string, ext = "jpg"): string {
  return `${itineraryId}/${fileId}.${ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg"}`
}

/** The owner's cover page, for a trip id. */
export function coverHref(itineraryId: string): string {
  return `/cover/${itineraryId}`
}

/** "photo 1 · the cover", "photo 2". */
export function coverSlotLabel(index: number): string {
  return index === 0 ? "photo 1 · the cover" : `photo ${index + 1}`
}

export const COVER_COPY = {
  title: "cover media",
  sub: (kind: "trip" | "event") => `what people see first when your ${kind} shows up on discover.`,
  photosTab: "photos",
  noneTab: "none",
  photosHelp: "up to 3 photos. the first one is the cover. people swipe sideways through the rest, then land on your plan.",
  noneHelp: "no photos. discover shows your plan card, built from your title and stops.",
  publicLabel: "public. shown on discover.",
  albumNote: "these are separate from the group photos, which only people with your link see.",
  backing: "your title always sits on a dark backing, so it reads on any photo. anyone on discover can see these photos, so pick ones your friends are fine with.",
  privateNote: (kind: "trip" | "event") => `this ${kind} is private, so it isn't on discover. the cover shows once you make it public.`,
  add: (n: number) => `add photo ${n}`,
  save: "save cover",
  saving: "saving…",
  saved: "saved",
  skip: "skip for now",
  failed: "that didn't save. check your connection and try again.",
  tooBig: "that photo couldn't be read. try a jpg or png.",
  notYours: "only the person who made this can change its cover.",
  preview: "how it looks on discover",
  withCover: "with your cover",
  withNone: "with “none”: we build one",
  /** Story 87: in the editor of a made plan, where the 2nd and 3rd photos are added. */
  editorLink: "add up to 3 photos for discover",
  editorSaveFirst: "save your changes, then add up to 3 photos for discover.",
  /** Story 87: the plan's own cover photo, brought in as photo 1. */
  fromPlan: "your plan's cover photo. save to use it here too.",
} as const

/** The words on the owner's button on the trip page. */
export function coverButtonLabel(count: number): string {
  return count > 0 ? `cover media · ${count} photo${count === 1 ? "" : "s"}` : "add cover media"
}

export const REPORT_REASONS = [
  { value: "inappropriate", label: "nudity or something sexual" },
  { value: "harassment", label: "bullying or a threat" },
  { value: "spam", label: "spam or an ad" },
  { value: "misleading", label: "fake or misleading" },
  { value: "copyright", label: "someone else’s photo" },
  { value: "other", label: "something else" },
] as const

export type ReportReason = (typeof REPORT_REASONS)[number]["value"]

/** What the report sheet says once it has gone in. */
export function reportedLine(hadMedia: boolean): string {
  return hadMedia ? "thanks. its photos are off discover until we've looked." : "thanks. we'll take a look."
}

/** What a response from POST /api/itineraries/[id]/report means for the sheet. */
export function reportOutcome(status: number): "sent" | "already" | "sign-in" | "own" | "failed" {
  if (status >= 200 && status < 300) return "sent"
  if (status === 409) return "already"
  if (status === 401) return "sign-in"
  if (status === 400) return "own"
  return "failed"
}
