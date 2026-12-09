/**
 * Short pieces of site copy that live in the `site_content` table so they can
 * be edited without a deploy. The defaults below are only what shows if the
 * table cannot be reached; the table is the source of truth.
 */

export interface SiteContent {
  key: string
  title: string
  body: string
}

export const WHY_TINERARY_KEY = "home.why_tinerary"

export type GlossaryTerm = "auteur" | "season" | "issue"

export const GLOSSARY_TERMS: GlossaryTerm[] = ["auteur", "season", "issue"]

export function glossaryKey(term: GlossaryTerm): string {
  return `about.${term}`
}

/** Where a term is explained: one paragraph each, on the single /about page. */
export function glossaryHref(term: GlossaryTerm): string {
  return `/about#${term}`
}

export const DEFAULT_CONTENT: Record<string, SiteContent> = {
  [WHY_TINERARY_KEY]: {
    key: WHY_TINERARY_KEY,
    title: "Why Tinerary",
    body: "The plan never made it out of the group chat. You booked the flight. You booked the room. Then you landed and nobody knew what to do. Tinerary is for that part. Steal a trip from someone who's already been, and show up with a plan.",
  },
  "about.auteur": {
    key: "about.auteur",
    title: "Auteur",
    body: "An auteur is a traveller we invite to publish an itinerary in their own voice: where they went, in what order, and why. Auteurs are hand-picked, and theirs are the trips you can steal.",
  },
  "about.season": {
    key: "about.season",
    title: "Season",
    body: "A season is a dated release: a set of auteurs and their itineraries that come out together. Each season has a number and a release date, and past seasons stay in the archive.",
  },
  "about.issue": {
    key: "about.issue",
    title: "Issue",
    body: "An issue is a numbered entry in the Journal. Issues are numbered in the order they are published, so Issue 1 is the first thing we ran.",
  },
}

/** Blank lines separate paragraphs; single line breaks are kept inside one. */
export function paragraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
}

/** Rows from the table, with the default standing in for any key that is missing. */
export function withDefaults(keys: string[], rows: SiteContent[] | null | undefined): Record<string, SiteContent> {
  const out: Record<string, SiteContent> = {}
  for (const key of keys) {
    const row = rows?.find((r) => r.key === key && r.body?.trim())
    out[key] = row ?? DEFAULT_CONTENT[key] ?? { key, title: "", body: "" }
  }
  return out
}

export function issueLabel(issueNumber: number | null | undefined): string | null {
  return typeof issueNumber === "number" && issueNumber > 0 ? `Issue ${issueNumber}` : null
}
