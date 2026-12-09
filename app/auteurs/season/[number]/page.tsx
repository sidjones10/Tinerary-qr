import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { PageHero } from "@/components/site/page-hero"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { ReleasedSeason, UpcomingSeason } from "@/components/season-view"
import { Term } from "@/components/glossary-link"
import { getSeasons } from "@/lib/season-data"
import { isSeasonReleased, seasonDateText } from "@/lib/seasons"

type Params = { params: Promise<{ number: string }> }

async function findSeason(raw: string) {
  const number = Number(raw)
  if (!Number.isInteger(number) || number < 1) return null
  return (await getSeasons()).find((s) => s.number === number) ?? null
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const season = await findSeason((await params).number)
  return { title: season ? `${season.title} — Tinerary` : "Season — Tinerary" }
}

/** One season on its own page: how past seasons stay viewable. */
export default async function SeasonPage({ params }: Params) {
  const season = await findSeason((await params).number)
  if (!season) notFound()

  return (
    <div className="brand-page min-h-screen">
      <SiteHeader />
      <PageHero
        eyebrow={
          <>
            <Term term="season">Season</Term> {season.number} · {seasonDateText(season)}
          </>
        }
        title={season.title}
        lead={
          <>
            The <Term term="auteur">auteurs</Term> and itineraries released together.
          </>
        }
      />
      <main className="max-w-6xl mx-auto px-6 pt-12 pb-24 space-y-12">
        {isSeasonReleased(season) ? <ReleasedSeason season={season} /> : <UpcomingSeason season={season} />}
        <Link href="/auteurs" className="btn-brand-outline">
          All auteurs
        </Link>
      </main>
      <SiteFooter />
    </div>
  )
}
