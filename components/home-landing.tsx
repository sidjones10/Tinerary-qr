"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { CalendarDays, MapPin, Type } from "lucide-react"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { TripCard } from "@/components/trip-card"
import { TripActivityList } from "@/components/trip-activity-list"
import { CopyTripLinkButton, getCanonicalTripUrl } from "@/components/copy-trip-link-button"
import { FoundersListSignup } from "@/components/founders-list-signup"
import { getFeaturedTrips, type FeaturedTrip } from "@/lib/featured-trips"
import { tripPath } from "@/lib/trip-link"
import { WhyTinerary } from "@/components/why-tinerary"

/**
 * Homepage for logged-out visitors. The product is on the first screen (a
 * real featured trip, rendered with the same card and itinerary components
 * the trip pages use) and the page then walks through what you do with it.
 */
export function HomeLanding() {
  // null = still loading; [] = nothing featured yet.
  const [trips, setTrips] = useState<FeaturedTrip[] | null>(null)

  useEffect(() => {
    let cancelled = false
    getFeaturedTrips(6)
      .then((result) => !cancelled && setTrips(result))
      .catch(() => !cancelled && setTrips([]))
    return () => {
      cancelled = true
    }
  }, [])

  // Lead with the trip that has the most to show.
  const lead = trips?.length
    ? [...trips].sort((a, b) => b.activities.length - a.activities.length)[0]
    : null

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* ── Hero ─────────────────────────────────────────────────────── */}
        <section className="bg-brand">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-6 py-12 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-20">
            <div>
              <h1 className="brand-heading text-4xl sm:text-5xl lg:text-6xl">
                Get the trip out of the group chat.
              </h1>
              <p className="mt-5 max-w-xl text-lg sm:text-xl">
                One link, everyone&apos;s plans, who&apos;s actually in.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href="/browse" className="btn-on-brand">
                  Browse trips
                </Link>
                <a href="#early-access" className="btn-on-brand-outline">
                  Get early access
                </a>
              </div>
            </div>

            <HeroTrip trip={lead} loading={trips === null} />
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────────────────── */}
        <section aria-labelledby="how-heading" className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
          <h2 id="how-heading" className="brand-heading text-3xl sm:text-4xl">
            How it works
          </h2>
          <ol className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
            <Step number={1} title="Start a trip" text="Give it a name, a place and dates. That's enough to begin.">
              <StartTripCrop trip={lead} />
            </Step>
            <Step number={2} title="Send the link" text="One link for the whole group. Nobody needs an account to open it.">
              <SendLinkCrop trip={lead} />
            </Step>
            <Step
              number={3}
              title="Everyone adds and RSVPs"
              text="Plans go on the trip, and each person says whether they're in."
            >
              <RsvpCrop trip={lead} />
            </Step>
          </ol>
        </section>

        {/* ── Featured trips ───────────────────────────────────────────── */}
        {trips !== null && trips.length > 0 && (
          <section aria-labelledby="featured-heading" className="bg-brand-tint">
            <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 id="featured-heading" className="brand-heading text-3xl sm:text-4xl">
                  Featured trips
                </h2>
                <Link
                  href="/browse"
                  className="inline-flex min-h-[44px] items-center font-semibold lowercase text-brand-ink underline underline-offset-4"
                >
                  Browse all trips
                </Link>
              </div>
              <ul className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {trips.map((trip, i) => (
                  <li key={trip.id} className={i % 2 ? "brand-tilt-r" : "brand-tilt-l"}>
                    <TripCard trip={trip} />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* ── Why Tinerary: below the product sections; copy comes from site_content ── */}
        <WhyTinerary />

        {/* ── Early access ─────────────────────────────────────────────── */}
        <section id="early-access" aria-labelledby="early-heading" className="scroll-mt-20 bg-brand">
          <div className="mx-auto max-w-3xl px-6 py-16 text-center sm:py-20">
            <h2 id="early-heading" className="brand-heading text-3xl sm:text-4xl">
              Get early access
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-lg">
              Join and we&apos;ll email you when new features and trips go live. Nothing else.
            </p>
            <FoundersListSignup
              source="homepage"
              tone="brand"
              placeholder="you@example.com"
              className="mt-8"
            />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}

/** The featured trip beside the headline: the real card plus its first plans. */
function HeroTrip({ trip, loading }: { trip: FeaturedTrip | null; loading: boolean }) {
  if (loading) {
    return (
      <div aria-hidden="true" className="h-[420px] w-full animate-pulse rounded-3xl border-2 border-white/60 bg-white/25" />
    )
  }

  if (!trip) {
    // Nothing featured yet: keep the hero honest rather than faking a trip.
    return (
      <div className="brand-card p-6">
        <p className="brand-eyebrow text-brand-muted">Featured trips</p>
        <p className="brand-heading mt-2 text-2xl">We&apos;re picking the first trips to feature.</p>
        <p className="mt-2 text-brand-muted">
          Get early access below and we&apos;ll email you when they&apos;re up.
        </p>
      </div>
    )
  }

  const preview = trip.activities.slice(0, 2)
  const remaining = trip.activities.length - preview.length

  return (
    <div className="mx-auto w-full min-w-0 max-w-md lg:max-w-none">
      <TripCard trip={trip} headingLevel="h2" />
      {preview.length > 0 && (
        <div className="brand-card mt-5 p-3">
          <p className="brand-eyebrow px-1 pb-2 text-brand-muted">On the trip</p>
          <TripActivityList activities={preview} compact />
          {remaining > 0 && (
            <Link
              href={tripPath(trip)}
              className="mt-1 inline-flex min-h-[44px] items-center px-1 text-sm font-semibold lowercase text-brand-ink underline underline-offset-4"
            >
              See {remaining} more {remaining === 1 ? "plan" : "plans"}
            </Link>
          )}
        </div>
      )}
    </div>
  )
}

function Step({
  number,
  title,
  text,
  children,
}: {
  number: number
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <li className="flex min-w-0 flex-col">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-ink text-sm font-bold text-white"
        >
          {number}
        </span>
        <h3 className="brand-heading text-2xl">{title}</h3>
      </div>
      <p className="mt-3 text-brand-muted">{text}</p>
      <div className="mt-5 min-w-0 flex-1 rounded-3xl bg-brand-tint p-4 pb-5 pr-5">{children}</div>
    </li>
  )
}

/* The three crops below show the product's own UI filled with the featured
   trip's real details. They are previews, not controls, so the non-working
   parts are hidden from assistive tech and cannot be focused. */

function Field({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs font-semibold lowercase text-brand-muted">{label}</p>
      <div className="flex min-h-[40px] items-center gap-2 rounded-full border-2 border-brand-line bg-white px-4 text-sm text-brand-ink">
        {icon}
        <span className="truncate">{value}</span>
      </div>
    </div>
  )
}

function StartTripCrop({ trip }: { trip: FeaturedTrip | null }) {
  return (
    <div aria-hidden="true" className="brand-card space-y-3 p-4">
      <Field icon={<Type className="h-4 w-4 text-brand-muted" />} label="Trip name" value={trip?.title || "Name your trip"} />
      <Field icon={<MapPin className="h-4 w-4 text-brand-muted" />} label="Where" value={trip?.location || "Add a place"} />
      <Field icon={<CalendarDays className="h-4 w-4 text-brand-muted" />} label="When" value={trip?.dates || "Pick dates"} />
    </div>
  )
}

function SendLinkCrop({ trip }: { trip: FeaturedTrip | null }) {
  if (!trip) {
    return (
      <div aria-hidden="true" className="brand-card p-4">
        <p className="truncate rounded-full border-2 border-brand-line bg-white px-4 py-2 text-sm text-brand-muted">
          tinerary.com/event/your-trip
        </p>
      </div>
    )
  }

  // This one works: it copies the featured trip's real link.
  return (
    <div className="brand-card min-w-0 space-y-3 p-4">
      <p className="truncate rounded-full border-2 border-brand-line bg-white px-4 py-2 text-sm text-brand-muted">
        {getCanonicalTripUrl(trip.id, trip.slug).replace(/^https?:\/\//, "")}
      </p>
      <CopyTripLinkButton tripId={trip.id} slug={trip.slug} label="Copy this trip's link" />
    </div>
  )
}

function RsvpCrop({ trip }: { trip: FeaturedTrip | null }) {
  const first = trip?.activities.slice(0, 1) ?? []
  return (
    <div aria-hidden="true" className="space-y-3">
      {first.length > 0 && <TripActivityList activities={first} compact />}
      <div className="brand-card p-4">
        <p className="brand-heading text-lg">Are you in?</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm font-semibold lowercase">
          <span className="bg-brand rounded-full px-2 py-2">Going</span>
          <span className="rounded-full border-2 border-brand-ink px-2 py-1.5">Maybe</span>
          <span className="rounded-full border-2 border-brand-ink px-2 py-1.5">Can&apos;t go</span>
        </div>
      </div>
    </div>
  )
}
