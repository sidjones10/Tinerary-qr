/**
 * Story 104: the terms and the privacy page are written as data, so the
 * pages, the review copy in docs/legal and the tests all read the same words.
 *
 * Inline text may use **bold** and [label](href). Nothing else is parsed.
 */
export type LegalBlock =
  | { p: string }
  | { h: string }
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } }

export interface LegalSection {
  id: string
  title: string
  blocks: LegalBlock[]
}

export interface LegalDoc {
  /** Page heading, lowercase like the rest of the site. */
  title: string
  /** Bumped whenever the words change; sign-up records the terms version. */
  version: string
  /** Shown as "effective" at the top, e.g. "15 january 2027". */
  effective: string
  /** The same date as YYYY-MM-DD, for the 30-day "what changed" note. */
  effectiveIso: string
  /** One plain line above everything else. */
  topLine?: string
  /** "what changed" notes, shown at the top for 30 days after `effective`. */
  changed: string[]
  sections: LegalSection[]
}

export interface InlinePiece {
  text: string
  bold?: boolean
  href?: string
}

/** Splits **bold** and [label](href) out of a line of legal text. */
export function inlinePieces(text: string): InlinePiece[] {
  const pieces: InlinePiece[] = []
  const pattern = /\*\*(.+?)\*\*|\[(.+?)\]\((.+?)\)/g
  let last = 0
  for (const m of text.matchAll(pattern)) {
    const at = m.index ?? 0
    if (at > last) pieces.push({ text: text.slice(last, at) })
    if (m[1] !== undefined) pieces.push({ text: m[1], bold: true })
    else pieces.push({ text: m[2], href: m[3] })
    last = at + m[0].length
  }
  if (last < text.length) pieces.push({ text: text.slice(last) })
  return pieces
}

/** Every word a reader can see in a document, for tests and search. */
export function legalPlainText(doc: LegalDoc): string {
  const out: string[] = [doc.title, doc.effective, doc.topLine ?? "", ...doc.changed]
  for (const s of doc.sections) {
    out.push(s.title)
    for (const b of s.blocks) {
      if ("p" in b) out.push(b.p)
      else if ("h" in b) out.push(b.h)
      else if ("list" in b) out.push(...b.list)
      else out.push(...b.table.head, ...b.table.rows.flat())
    }
  }
  return out.join("\n")
}

/** True while the "what changed" note should still show (30 days from the effective date). */
export function showWhatChanged(effectiveIso: string, now: Date = new Date()): boolean {
  const start = Date.parse(effectiveIso)
  if (Number.isNaN(start)) return true
  const days = (now.getTime() - start) / 86_400_000
  return days < 30
}
