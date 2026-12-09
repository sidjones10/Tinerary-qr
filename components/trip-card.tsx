import Link from "next/link"
import { Calendar, MapPin } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

export interface TripCardData {
  id: string
  title: string
  location: string | null
  imageUrl: string | null
  dates: string
  isTrip: boolean
  author: { name: string; username: string | null; avatarUrl: string | null } | null
}

/**
 * A trip as a card: cover (or the brand gradient), title, place, dates and
 * who planned it. The whole card links to the trip's own page.
 */
export function TripCard({ trip, headingLevel = "h3" }: { trip: TripCardData; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel

  return (
    <article className="brand-card group relative flex h-full flex-col overflow-hidden text-neutral-900 transition-shadow hover:shadow-lg focus-within:shadow-lg">
      <div className="relative aspect-[16/10] w-full bg-brand-vivid">
        {trip.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={trip.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-white px-3 py-1 text-xs font-semibold text-neutral-900">
          {trip.isTrip ? "Trip" : "Event"}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <Heading className="text-lg font-bold leading-snug">
          {/* The link's hit area is stretched over the whole card. */}
          <Link href={`/event/${trip.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
            {trip.title}
          </Link>
        </Heading>

        <div className="mt-2 space-y-1 text-sm text-neutral-700">
          {trip.location && (
            <p className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {trip.location}
            </p>
          )}
          {trip.dates && (
            <p className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
              {trip.dates}
            </p>
          )}
        </div>

        {trip.author && (
          <div className="mt-auto flex items-center gap-2 pt-4">
            <Avatar className="h-7 w-7">
              {trip.author.avatarUrl && <AvatarImage src={trip.author.avatarUrl} alt="" />}
              <AvatarFallback className="text-xs">{trip.author.name[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <p className="text-sm">
              <span className="font-medium">{trip.author.name}</span>
              {trip.author.username && <span className="ml-1.5 text-neutral-600">@{trip.author.username}</span>}
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
