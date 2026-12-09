"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Calendar, Clock, MapPin } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { CopyTripLinkButton } from "@/components/copy-trip-link-button"
import { FEED_RETURN_KEY } from "@/lib/feed-position"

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
  title: string
  type?: string
  image_url?: string | null
  date?: string | null
  location?: string | null
  description?: string | null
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
    <div className="min-h-screen bg-white text-neutral-900">
      <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2">
          <Button variant="ghost" asChild className="min-h-[44px] -ml-3 px-3">
            <Link href="/browse" onClick={handleBack}>
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              Back to trips
            </Link>
          </Button>
          <Button asChild className="min-h-[44px]">
            <Link href="/auth?tab=signup">Sign up</Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-20">
        <div className="relative mt-4 aspect-[16/9] w-full overflow-hidden rounded-xl bg-gradient-to-br from-orange-500 to-pink-500">
          {trip.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={trip.image_url} alt="" className="h-full w-full object-cover" />
          )}
        </div>

        <p className="mt-6 text-sm font-semibold uppercase tracking-wide text-neutral-600">
          {isTrip ? "Trip" : "Event"}
        </p>
        <h1 className="mt-1 text-3xl font-bold leading-tight sm:text-4xl">{trip.title}</h1>

        <dl className="mt-4 flex flex-col gap-2 text-base text-neutral-700 sm:flex-row sm:flex-wrap sm:gap-x-6">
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
              <p className="text-sm text-neutral-600">Planned by</p>
              <p className="font-medium">
                {trip.host_name}
                {trip.host_username && (
                  <span className="ml-2 font-normal text-neutral-600">{trip.host_username}</span>
                )}
              </p>
            </div>
          </div>
        )}

        <div className="mt-6">
          <CopyTripLinkButton tripId={trip.id} variant="outline" label="Share this trip" />
        </div>

        {trip.description && (
          <p className="mt-6 whitespace-pre-line text-lg leading-relaxed text-neutral-800">{trip.description}</p>
        )}

        <section aria-labelledby="itinerary-heading" className="mt-10">
          <h2 id="itinerary-heading" className="text-xl font-bold">
            Itinerary
          </h2>

          {days.length === 0 ? (
            <p className="mt-3 text-neutral-600">No plans have been added to this {isTrip ? "trip" : "event"} yet.</p>
          ) : (
            <div className="mt-4 space-y-8">
              {days.map((day) => (
                <div key={`${day.day}-${day.date}`}>
                  {(isTrip || days.length > 1) && (
                    <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-600">
                      Day {day.day}
                      {formatDayLabel(day.date) && <span className="font-normal"> · {formatDayLabel(day.date)}</span>}
                    </h3>
                  )}
                  <ol className="space-y-3">
                    {day.activities.map((activity) => (
                      <li key={activity.id} className="rounded-xl border border-neutral-200 p-4">
                        <p className="font-semibold">{activity.title}</p>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-600">
                          {activity.time && (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {activity.time}
                            </span>
                          )}
                          {activity.location && (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                              {activity.location}
                            </span>
                          )}
                        </div>
                        {activity.description && (
                          <p className="mt-2 whitespace-pre-line text-neutral-800">{activity.description}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mt-12 rounded-xl border border-neutral-200 p-6 text-center">
          <h2 className="text-xl font-bold">Planning something like this?</h2>
          <p className="mt-2 text-neutral-700">
            Start a trip, send one link, and see who's actually in.
          </p>
          <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild className="min-h-[44px]">
              <Link href="/auth?tab=signup">Create an account</Link>
            </Button>
            <Button asChild variant="outline" className="min-h-[44px]">
              <Link href="/browse">Browse more trips</Link>
            </Button>
          </div>
        </section>
      </main>
    </div>
  )
}
