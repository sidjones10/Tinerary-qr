import Link from "next/link"
import { FoundersListSignup } from "@/components/founders-list-signup"
import { TripCard } from "@/components/trip-card"
import { getSeasonAuteurs, getSeasonItineraries } from "@/lib/season-data"
import { AUTEUR_TIERS, seasonArrivalLine, seasonDateText, seasonHref, type Auteur, type Season } from "@/lib/seasons"

function AuteurCard({ auteur }: { auteur: Auteur }) {
  const name = auteur.profileId ? (
    <Link href={`/user/${auteur.profileId}`} className="underline-offset-4 hover:underline">
      {auteur.name}
    </Link>
  ) : (
    auteur.name
  )
  return (
    <li>
      <div className="aspect-[3/4] bg-brand mb-4 overflow-hidden flex items-center justify-center rounded-3xl border-2 border-brand-ink shadow-[5px_5px_0_var(--brand-ink)]">
        {auteur.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={auteur.imageUrl} alt={auteur.name} className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden="true" className="brand-heading normal-case text-6xl">
            {auteur.name
              .split(/\s+/)
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </span>
        )}
      </div>
      <h3 className="brand-heading normal-case text-2xl mb-2">{name}</h3>
      <p className="text-sm text-brand-muted leading-relaxed">{auteur.bio}</p>
    </li>
  )
}

/** A season that is out: its auteurs by tier, then its featured itineraries. */
export async function ReleasedSeason({ season }: { season: Season }) {
  const [auteurs, itineraries] = await Promise.all([getSeasonAuteurs(season.id), getSeasonItineraries(season.id)])

  return (
    <div className="space-y-16">
      {auteurs.length === 0 && itineraries.length === 0 && (
        <p className="text-brand-muted">Nothing has been published for {season.title} yet.</p>
      )}

      {AUTEUR_TIERS.map((tier) => {
        const list = auteurs.filter((a) => a.tier === tier.label)
        if (list.length === 0) return null
        return (
          <section key={tier.label}>
            <div className="border-b border-brand-line pb-3 mb-8 flex flex-wrap items-baseline gap-4">
              <h2 className="brand-heading text-2xl">{tier.heading}</h2>
              {tier.description && <p className="text-sm text-brand-muted">{tier.description}</p>}
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
              {list.map((a) => (
                <AuteurCard key={a.id} auteur={a} />
              ))}
            </ul>
          </section>
        )
      })}

      {itineraries.length > 0 && (
        <section>
          <div className="border-b border-brand-line pb-3 mb-8">
            <h2 className="brand-heading text-2xl">The itineraries</h2>
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {itineraries.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/** A season still to come: when it arrives, and a way to hear about it. */
export function UpcomingSeason({ season, headingLevel = "h2" }: { season: Season; headingLevel?: "h1" | "h2" }) {
  const Heading = headingLevel
  return (
    <section className="brand-card px-6 py-12 sm:p-12 text-center">
      <Heading className="brand-heading normal-case text-2xl sm:text-4xl mb-3">{seasonArrivalLine(season)}</Heading>
      <p className="text-brand-muted mb-8 max-w-md mx-auto">
        Leave your email and we&rsquo;ll tell you when the auteurs and their itineraries are out.
      </p>
      <FoundersListSignup source="auteurs" tone="light" placeholder="you@example.com" buttonLabel="Tell me first" />
    </section>
  )
}

/** Earlier seasons, each on its own page. */
export function SeasonArchive({ seasons }: { seasons: Season[] }) {
  if (seasons.length === 0) return null
  return (
    <section>
      <div className="border-b border-brand-line pb-3 mb-6">
        <h2 className="brand-heading text-2xl">Archive</h2>
      </div>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {seasons.map((season) => (
          <li key={season.id}>
            <Link href={seasonHref(season)} className="brand-card-flat flex min-h-[64px] items-center justify-between gap-4 px-5 py-4">
              <span className="brand-heading normal-case text-xl">{season.title}</span>
              <span className="text-sm text-brand-muted">{seasonDateText(season)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
