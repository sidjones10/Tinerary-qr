import Link from "next/link"
import { glossaryHref, type GlossaryTerm } from "@/lib/site-content"

/**
 * Wrap the first use of "auteur", "season" or "issue" on a page: it links to
 * that term's one-paragraph explainer on /about.
 */
export function Term({ term, children, className = "" }: { term: GlossaryTerm; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={glossaryHref(term)}
      title={`What is ${term === "auteur" || term === "issue" ? "an" : "a"} ${term}?`}
      className={`underline decoration-dotted decoration-2 underline-offset-4 hover:decoration-solid ${className}`}
    >
      {children}
    </Link>
  )
}
