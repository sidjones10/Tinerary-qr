import Link from "next/link"
import type { Metadata } from "next"

import { FoundersListSignup } from "@/components/founders-list-signup"
import { auteurs, type Auteur, type AuteurTier } from "@/lib/auteurs"

export const metadata: Metadata = {
  title: "Auteurs — Tinerary",
  description: "The travel auteurs behind Tinerary's first season. Announcing soon.",
}

const tiers: { label: AuteurTier; heading: string; description: string }[] = [
  { label: "Founder", heading: "The Founder", description: "" },
  { label: "Anchor", heading: "The Anchors", description: "Names that carry their own editorial weight." },
  {
    label: "Taste-Maker",
    heading: "The Taste-Makers",
    description: "Smaller audiences, outsized influence on the people the anchors influence.",
  },
  { label: "Wildcard", heading: "The Wildcards", description: "From outside travel." },
]

function AuteurCard({ auteur }: { auteur: Auteur }) {
  return (
    <li>
      <div className="aspect-[3/4] bg-neutral-100 mb-4 overflow-hidden flex items-center justify-center">
        {auteur.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={auteur.imageUrl} alt={auteur.name} className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden="true" className="font-serif text-5xl opacity-30">
            {auteur.name
              .split(/\s+/)
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </span>
        )}
      </div>
      <h3 className="font-serif text-xl mb-2">{auteur.name}</h3>
      <p className="text-sm opacity-80 leading-relaxed">{auteur.bio}</p>
    </li>
  )
}

export default function AuteursPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <header className="border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between text-sm tracking-[0.2em] uppercase">
          <Link href="/">Tinerary</Link>
          <nav className="flex items-center gap-5">
            <Link href="/browse" className="hover:opacity-70">Browse</Link>
            <Link href="/journal" className="hover:opacity-70">Journal</Link>
            <Link href="/auth" className="hover:opacity-70">Sign in</Link>
          </nav>
        </div>
      </header>

      <section className="max-w-4xl mx-auto px-6 pt-16 pb-10">
        <p className="text-xs tracking-[0.4em] uppercase opacity-60 mb-3">Season One</p>
        <h1 className="font-serif text-4xl sm:text-6xl leading-tight mb-6">The Auteurs.</h1>
        <p className="text-base sm:text-lg opacity-80 max-w-2xl">
          Hand-picked travellers, each with a featured itinerary in their own voice.
        </p>
      </section>

      <main className="max-w-6xl mx-auto px-6 pb-24 space-y-16">
        {/* Rendered from lib/auteurs.ts. Tiers with nobody announced are skipped. */}
        {tiers.map((tier) => {
          const list = auteurs.filter((a) => a.tier === tier.label)
          if (list.length === 0) return null
          return (
            <section key={tier.label}>
              <div className="border-b border-neutral-200 pb-3 mb-8 flex flex-wrap items-baseline gap-4">
                <h2 className="font-serif text-2xl">{tier.heading}</h2>
                {tier.description && <p className="text-sm opacity-70">{tier.description}</p>}
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
                {list.map((a) => (
                  <AuteurCard key={a.name} auteur={a} />
                ))}
              </ul>
            </section>
          )
        })}

        <section className="border border-neutral-200 px-6 py-12 sm:p-12 text-center">
          <h2 className="font-serif text-2xl sm:text-3xl mb-3">Season One — announcing soon</h2>
          <p className="opacity-70 mb-8 max-w-md mx-auto">
            {auteurs.length > 0
              ? "More auteurs are on the way. Leave your email and we'll tell you when they're announced."
              : "Leave your email and we'll tell you when the first auteurs are announced."}
          </p>
          <FoundersListSignup
            source="auteurs"
            tone="light"
            placeholder="you@example.com"
            buttonLabel="Tell me first"
          />
        </section>
      </main>
    </div>
  )
}
