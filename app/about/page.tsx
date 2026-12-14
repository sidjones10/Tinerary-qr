import type { Metadata } from "next"
import Link from "next/link"
import { PageHero } from "@/components/site/page-hero"
import { AppHeader } from "@/components/app-header"
import { SiteFooter } from "@/components/site/site-footer"
import { getSiteContent } from "@/lib/site-content-server"
import { GLOSSARY_TERMS, WHY_TINERARY_KEY, glossaryKey, paragraphs } from "@/lib/site-content"

export const metadata: Metadata = {
  // The layout adds " · Tinerary".
  title: "About",
  description: "Why Tinerary exists, and what we mean by auteur, season and issue.",
}

const MORE: Record<string, { href: string; label: string }> = {
  auteur: { href: "/auteurs", label: "Meet the auteurs" },
  season: { href: "/auteurs", label: "See the current season" },
  issue: { href: "/journal", label: "Read the Journal" },
}

/**
 * The one place the site's own words are explained. Each term has an anchor
 * (#auteur, #season, #issue) that its first use on any other page links to.
 */
export default async function AboutPage() {
  const keys = [WHY_TINERARY_KEY, ...GLOSSARY_TERMS.map(glossaryKey)]
  const content = await getSiteContent(keys)
  const why = content[WHY_TINERARY_KEY]

  return (
    <div className="brand-page min-h-screen">
      <AppHeader />
      <PageHero eyebrow="About" title="What we mean." lead="Why Tinerary exists, and the three words we use that need explaining." />

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-12">
        {/* Story 105: the name, once, in words a search engine reads. */}
        <p className="mb-10 text-lg leading-relaxed">tinerary, like itinerary without the i.</p>
        <section aria-labelledby="about-why">
          <h2 id="about-why" className="brand-heading text-2xl sm:text-3xl">
            {why.title}
          </h2>
          <div className="mt-4 space-y-4 text-lg leading-relaxed">
            {paragraphs(why.body).map((text, i) => (
              <p key={i}>{text}</p>
            ))}
          </div>
        </section>

        <h2 className="brand-heading mt-16 text-2xl sm:text-3xl">The words we use</h2>
        <dl className="mt-6 space-y-6">
          {GLOSSARY_TERMS.map((term) => {
            const entry = content[glossaryKey(term)]
            return (
              <div key={term} id={term} className="brand-card-flat scroll-mt-24 p-6 target:shadow-[5px_5px_0_var(--brand-ink)]">
                <dt className="brand-heading text-2xl">{entry.title}</dt>
                <dd className="mt-2 text-lg leading-relaxed">
                  {/* One paragraph each, by design. */}
                  <p>{paragraphs(entry.body).join(" ")}</p>
                  <Link
                    href={MORE[term].href}
                    className="mt-3 inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4"
                  >
                    {MORE[term].label}
                  </Link>
                </dd>
              </div>
            )
          })}
        </dl>
      </main>
      <SiteFooter />
    </div>
  )
}
