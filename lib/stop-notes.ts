/**
 * Story 90: notes are hidden the same way addresses are.
 *
 * A stop's note ("door code 4471", "res for 6 under marcus") and the plan's
 * own note live in `stop_notes` and `plan_notes` (migration 130), which only
 * the owner and co-hosts read directly. Everyone else gets the notes they are
 * allowed from `trip_notes()`: people on the plan always, anyone with the
 * link of a plan that is not on discover, and every visitor when the owner
 * switched on "show notes to everyone". The open columns
 * (activities.description, itineraries.description) are kept empty.
 *
 * The page also masks in code: on a plan listed on discover, a note only
 * shows when trip_notes() gave it, so nothing leaks even if a column still
 * holds text (a migration that has not reached production yet).
 */

/** A row of trip_notes(). activity_id is null for the plan's own note. */
export interface TripNoteRow {
  activity_id: string | null
  note: string
}

/** Notes this viewer may see: by stop id, and the plan's own. */
export interface TripNotes {
  stops: Record<string, string>
  plan: string | null
}

export const NO_NOTES: TripNotes = { stops: {}, plan: null }

/** The answer of trip_notes() as notes by stop id plus the plan's own note. */
export function noteMap(rows: unknown): TripNotes {
  const notes: TripNotes = { stops: {}, plan: null }
  if (!Array.isArray(rows)) return notes
  for (const row of rows as TripNoteRow[]) {
    if (!row || typeof row.note !== "string" || !row.note.trim()) continue
    if (typeof row.activity_id === "string") notes.stops[row.activity_id] = row.note
    else if (row.activity_id === null) notes.plan = row.note
  }
  return notes
}

/**
 * What a note shows. The note this viewer was given; otherwise, on a plan
 * listed on discover, nothing; otherwise whatever the column still holds
 * (empty once migration 130 is live).
 */
export function shownNote(
  column: string | null | undefined,
  given: string | null | undefined,
  opts: { listed: boolean },
): string | null {
  if (given && given.trim()) return given
  if (opts.listed) return null
  return column && column.trim() ? column : null
}

/** The editor line under a note box on a public plan. */
export const NOTE_PRIVATE_LINE = "only people on the plan see notes."
