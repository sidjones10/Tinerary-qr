"use client"

import { useEffect } from "react"
import Link from "next/link"
import { logGrowthEvent } from "@/lib/growth"
import { useRouter } from "next/navigation"
import { ArrowLeft, Calendar, MapPin } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { TripActivityList } from "@/components/trip-activity-list"
import { SiteHeader } from "@/components/site/site-header"
import { StealTripBar } from "@/components/steal-trip-bar"
import { StolenFromCredit } from "@/components/stolen-from-credit"
import { GuestRsvp } from "@/components/guest-rsvp"
import { CopyTripLinkButton } from "@/components/copy-trip-link-button"
import { FEED_RETURN_KEY } from "@/lib/feed-position"
import { tripNoun, tripTypeLabel } from "@/lib/trip-type"

interface GuestActivity {
  id: string
  title: string
  time?: string | null
  location?: string | null
  description?: string | null
}

interface GuestDay {
  day: number
  date?: string | null
  activities: GuestActivity[]
}

export interface GuestTrip {
  id: string
  slug?: string | null
  title: string
  type?: string
  image_url?: string | null
  date?: string | null
  location?: string | null
  description?: string | null
  user_id?: string | null
  host_name?: string | null
  host_username?: string | null
  host_avatar?: string | null
  days?: GuestDay[]
}

function formatDayLabel(date?: string | null) {
  if (!date) return null
  // Trip days arrive either as "YYYY-MM-DD" or as Date#toDateString output.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : new Date(date)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
}

/**
 * Read-only trip page for logged-out visitors: what a friend sees when a trip
 * link lands in the group chat. Signed-in users get the full EventDetail.
 */
export function GuestTripDetail({ trip }: { trip: GuestTrip }) {
  const router = useRouter()

  // This page only renders for logged-out visitors: count the open.
  useEffect(() => {
    logGrowthEvent("link_opened_logged_out", trip.id)
  }, [trip.id])
  const days = (trip.days ?? []).filter((day) => day.activities?.length > 0)
  const isTrip = trip.type === "Trip"

  // If the visitor came from the feed, go back to it so it can restore their
  // place; on a direct load there is nothing to go back to, so open the feed.
  const handleBack = (e: React.MouseEvent) => {
    if (typeof window === "undefined") return
    if (sessionStorage.getItem(FEED_RETURN_KEY) && window.history.length > 1) {
      e.preventDefault()
      router.back()
    }
  }

  return (
    <div className="brand-page min-h-screen">
      <SiteHeader />

      <main className="mx-auto max-w-3xl px-4 pb-40 sm:pb-28">
        <Button variant="ghost" asChild className="mt-2 min-h-[44px] -ml-3 px-3">
          <Link href="/browse" onClick={handleBack}>
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            Back to trips
          </Link>
        </Button>

        <div className="relative mt-2 aspect-[16/9] w-full overflow-hidden rounded-3xl border-2 border-brand-ink bg-brand shadow-[5px_5px_0_var(--brand-ink)]">
          {trip.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={trip.image_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
        </div>

        <p className="mt-6 brand-eyebrow text-brand-muted">
          {tripTypeLabel(isTrip)}
        </p>
        <h1 className="brand-heading normal-case mt-1 text-4xl sm:text-5xl">{trip.title}</h1>

        <dl className="mt-4 flex flex-col gap-2 text-base text-brand-muted sm:flex-row sm:flex-wrap sm:gap-x-6">
          {trip.location && (
            <div className="flex items-center gap-2">
              <dt className="sr-only">Place</dt>
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              <dd>{trip.location}</dd>
            </div>
          )}
          {trip.date && (
            <div className="flex items-center gap-2">
              <dt className="sr-only">Dates</dt>
              <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
              <dd>{trip.date}</dd>
            </div>
          )}
        </dl>

        {trip.host_name && (
          <div className="mt-6 flex items-center gap-3">
            <Avatar className="h-10 w-10">
              {trip.host_avatar && <AvatarImage src={trip.host_avatar} alt="" />}
              <AvatarFallback>{trip.host_name[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm text-brand-muted">Planned by</p>
              <p className="font-medium">
                {trip.user_id ? (
                  <Link href={`/user/${trip.user_id}`} className="underline underline-offset-4">
                    {trip.host_name}
                  </Link>
                ) : (
                  trip.host_name
                )}
                {trip.host_username && (
                  <span className="ml-2 font-normal text-brand-muted">{trip.host_username}</span>
                )}
              </p>
            </div>
          </div>
        )}

        <StolenFromCredit tripId={trip.id} className="mt-4 text-brand-muted" />

        <div className="mt-6">
          <CopyTripLinkButton tripId={trip.id} slug={trip.slug} variant="outline" label={`Share this ${tripNoun(isTrip)}`} />
        </div>

        <div className="mt-8">
          <GuestRsvp tripId={trip.id} noun={tripNoun(isTrip)} />
        </div>

        {trip.description && (
          <p className="mt-6 whitespace-pre-line text-lg leading-relaxed text-brand-ink">{trip.description}</p>
        )}

        <section aria-labelledby="itinerary-heading" className="mt-10">
          <h2 id="itinerary-heading" className="brand-heading text-2xl">
            The {tripNoun(isTrip)}
          </h2>

          {days.length === 0 ? (
            <p className="mt-3 text-brand-muted">No plans have been added to this {tripNoun(isTrip)} yet.</p>
          ) : (
            <div className="mt-4 space-y-8">
              {days.map((day) => (
                <div key={`${day.day}-${day.date}`}>
                  {(isTrip || days.length > 1) && (
                    <h3 className="mb-3 brand-eyebrow text-brand-muted">
                      Day {day.day}
                      {formatDayLabel(day.date) && <span className="font-normal"> · {formatDayLabel(day.date)}</span>}
                    </h3>
                  )}
                  <TripActivityList activities={day.activities} />
                </div>
              ))}
            </div>
          )}
        </section>

      </main>

      <StealTripBar tripId={trip.id} noun={tripNoun(isTrip)} />
    </div>
  )
}
