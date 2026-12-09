import type { Metadata } from "next"

import { PageHero } from "@/components/site/page-hero"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { ReleasedSeason, SeasonArchive, UpcomingSeason } from "@/components/season-view"
import { Term } from "@/components/glossary-link"
import { getSeasons } from "@/lib/season-data"
import { arrangeSeasons, seasonArrivalLine, seasonDateText } from "@/lib/seasons"

export async function generateMetadata(): Promise<Metadata> {
  const { current, upcoming } = arrangeSeasons(await getSeasons())
  const description = current
    ? `The auteurs and itineraries of Tinerary ${current.title}.`
    : upcoming
      ? `${seasonArrivalLine(upcoming)}. Hand-picked travellers, each with an itinerary in their own voice.`
      : "Hand-picked travellers, each with an itinerary in their own voice."
  return { title: "Auteurs — Tinerary", description }
}

/**
 * Rendered from the seasons, auteurs and itineraries tables. Before a season
 * is out the page shows when it arrives and an email signup; after, it shows
 * that season's auteurs and itineraries, with earlier seasons in the archive.
 */
export default async function AuteursPage() {
  const { current, upcoming, archive } = arrangeSeasons(await getSeasons())
  const lead = current ?? upcoming

  return (
    <div className="brand-page min-h-screen">
      <SiteHeader />

      <PageHero
        eyebrow={
          lead ? (
            <>
              <Term term="season">{lead.title}</Term>
              {current ? ` · ${seasonDateText(current)}` : ""}
            </>
          ) : undefined
        }
        title={
          <>
            The <Term term="auteur">Auteurs</Term>.
          </>
        }
        lead="Hand-picked travellers, each with a featured itinerary in their own voice."
      />

      <main className="max-w-6xl mx-auto px-6 pt-12 pb-24 space-y-16">
        {current && <ReleasedSeason season={current} />}
        {upcoming && <UpcomingSeason season={upcoming} />}
        {!current && !upcoming && <p className="text-brand-muted">No season has been announced yet.</p>}
        <SeasonArchive seasons={archive} />
      </main>
      <SiteFooter />
    </div>
  )
}
