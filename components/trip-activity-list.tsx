import { Clock, MapPin } from "lucide-react"

export interface TripActivity {
  id: string
  title: string
  time?: string | null
  location?: string | null
  description?: string | null
}

/** The itinerary items of a trip, as shown on the trip page. */
export function TripActivityList({ activities, compact = false }: { activities: TripActivity[]; compact?: boolean }) {
  return (
    <ol className={compact ? "space-y-2" : "space-y-3"}>
      {activities.map((activity) => (
        <li key={activity.id} className={`rounded-xl border border-neutral-200 bg-white ${compact ? "p-3" : "p-4"}`}>
          <p className="font-semibold text-neutral-900">{activity.title}</p>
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
          {!compact && activity.description && (
            <p className="mt-2 whitespace-pre-line text-neutral-800">{activity.description}</p>
          )}
        </li>
      ))}
    </ol>
  )
}
