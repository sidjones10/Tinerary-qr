/**
 * Early-access polls. The rules (one vote per email, signed links, no closing
 * without a follow-up line) are enforced in the database; this file is the
 * wording and the URL shapes.
 */

export type PollState = "scheduled" | "open" | "ended" | "closed"

export interface PublicPollOption {
  id: string
  label: string
  votes?: number
  is_outcome?: boolean
}

export interface PublicPoll {
  slug: string
  question: string
  state: PollState
  opens_at: string
  closes_at: string
  options: PublicPollOption[]
  total_votes: number | null
  outcome: string | null
  follow_up: string | null
}

export type VoteResult = "voted" | "already" | "invalid" | "not_open" | "bad_option"

export const SETTLED_HEADING = "It’s settled!"

export function pollHref(slug: string): string {
  return `/poll/${slug}`
}

/** The link that goes in the email: one per address, signed by the database. */
export function voteLink(origin: string, slug: string, email: string, sig: string): string {
  return `${origin.replace(/\/$/, "")}/poll/${slug}/vote?e=${encodeURIComponent(email)}&s=${encodeURIComponent(sig)}`
}

export function slugify(question: string): string {
  return question
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "")
}

/** Trimmed, non-empty, de-duplicated option labels. */
export function cleanOptions(labels: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of labels) {
    const label = raw.trim()
    const key = label.toLowerCase()
    if (!label || seen.has(key)) continue
    seen.add(key)
    out.push(label)
  }
  return out
}

export interface PollDraftInput {
  question: string
  options: string[]
  opensAt: string
  closesAt: string
}

/** Why a poll can't be saved yet, or null when it can. */
export function pollDraftError(input: PollDraftInput): string | null {
  if (!input.question.trim()) return "Write the question."
  const options = cleanOptions(input.options)
  if (options.length < 2) return "A poll needs at least 2 different options."
  if (options.length > 5) return "A poll can have at most 5 options."
  const opens = Date.parse(input.opensAt)
  const closes = Date.parse(input.closesAt)
  if (Number.isNaN(opens) || Number.isNaN(closes)) return "Set when the poll opens and closes."
  if (closes <= opens) return "The poll has to close after it opens."
  return null
}

/** The follow-up line is required, and it is one line. */
export function followUpError(line: string): string | null {
  const text = line.trim()
  if (!text) return "Write the “what we’re doing about it” line. A poll can’t be closed without it."
  if (/\n/.test(text)) return "Keep it to one line."
  return null
}

export function percent(votes: number, total: number): number {
  return total > 0 ? Math.round((votes / total) * 100) : 0
}

export function voteMessage(result: VoteResult): string {
  switch (result) {
    case "voted":
      return "Your vote is in. Thank you."
    case "already":
      return "This email has already voted. One vote per address."
    case "not_open":
      return "Voting isn’t open for this poll."
    case "bad_option":
      return "That option isn’t part of this poll."
    default:
      return "This voting link isn’t valid. Use the link from your email."
  }
}

export function formatPollDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n")
}
