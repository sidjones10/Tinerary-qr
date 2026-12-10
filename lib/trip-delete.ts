// Deleting a trip, event or draft: what the confirm sheet says, the call that
// does it, and the one line home shows afterwards.

export const DELETE_YES = "delete"
export const DELETE_NO = "keep it"
export const DELETE_UNDO = "this can't be undone."
export const DELETE_FAILED = "that didn't delete. check your connection and try again."
export const DELETE_NOT_YOURS = "only the person who made this can delete it."
export const DELETED_LINE = "deleted."
export const DANGER_ZONE = "danger zone"

const noun = (kind?: string | null) => (kind === "event" ? "event" : "trip")

/** "delete trip" or "delete event": the button that opens the sheet. */
export function deleteLabel(kind?: string | null): string {
  return `delete ${noun(kind)}`
}

/** "3 people have answered." "1 person has answered." "nobody has answered yet." */
export function answeredText(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "nobody has answered yet."
  return count === 1 ? "1 person has answered." : `${count} people have answered.`
}

export interface DeleteAsk {
  title: string
  body: string
  undo: string
}

/** What the sheet says for a sent trip or event. `answered` is null while the count loads. */
export function deleteAsk(title: string, answered: number | null): DeleteAsk {
  const name = title.trim() || "untitled"
  return {
    title: `delete "${name}"?`,
    body: ["the link stops working for everyone.", answered === null ? "" : answeredText(answered)].filter(Boolean).join(" "),
    undo: DELETE_UNDO,
  }
}

/** What the sheet says for a draft: nobody else has seen it, so nobody is told. */
export function deleteDraftAsk(title: string): DeleteAsk {
  return { title: `delete "${title.trim() || "untitled"}"?`, body: "it's a draft, so only you have seen it.", undo: DELETE_UNDO }
}

export type DeleteOutcome = "deleted" | "gone" | "not-yours" | "failed"

/** What a response from DELETE /api/trips/[id] means. A trip that is already gone counts as done. */
export function deleteOutcome(status: number): DeleteOutcome {
  if (status === 200) return "deleted"
  if (status === 404) return "gone"
  if (status === 401 || status === 403) return "not-yours"
  return "failed"
}

/** Delete a trip or event for good. Resolves to how it went; never throws. */
export async function deleteTrip(id: string): Promise<DeleteOutcome> {
  try {
    const response = await fetch(`/api/trips/${encodeURIComponent(id)}`, { method: "DELETE" })
    return deleteOutcome(response.status)
  } catch {
    return "failed"
  }
}

/** Stored files grouped by bucket, as the storage API wants them. Bad entries are dropped. */
export function filesByBucket(files: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!Array.isArray(files)) return out
  for (const file of files) {
    const bucket = typeof file?.bucket === "string" ? file.bucket : ""
    const path = typeof file?.path === "string" ? file.path : ""
    if (!bucket || !path || path.includes("..")) continue
    ;(out[bucket] ||= []).push(decodeURIComponent(path))
  }
  return out
}

/**
 * Where a copy's "stolen from" credit goes: the original trip while it is
 * there, its author's profile once it has been deleted.
 */
export function stolenFromHref(source: { source_id?: string | null; author_id?: string | null }): string | null {
  if (source.source_id) return `/event/${source.source_id}`
  if (source.author_id) return `/user/${source.author_id}`
  return null
}

// The line home shows once after a delete.
const FLASH_KEY = "tinerary.flash"

export function leaveFlash(text: string = DELETED_LINE): void {
  try {
    window.sessionStorage.setItem(FLASH_KEY, text)
  } catch {
    // No storage: home just opens without the line.
  }
}

export function takeFlash(): string {
  try {
    const text = window.sessionStorage.getItem(FLASH_KEY) || ""
    if (text) window.sessionStorage.removeItem(FLASH_KEY)
    return text
  } catch {
    return ""
  }
}
