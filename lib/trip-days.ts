import { formatStopTime, groupStopsByDay, sortStops } from "@/lib/stop-times"

/**
 * The trip's stops, grouped into the days shown on the page. A stop without a
 * time shows no time, and a trip without a date shows no day date.
 */
export function buildTripDays(
  activities: any[] | null | undefined,
  isTrip: boolean,
  startDate: string | null,
  /** The trip's own time zone: every time and day here is read on its clock. */
  timeZone: string,
) {
  if (!activities || activities.length === 0) return []
  const toStop = (activity: any) => ({
    id: activity.id,
    title: activity.title,
    time: formatStopTime(activity.start_time, timeZone),
    location: activity.location,
    description: activity.description,
    going: 0,
    maybe: 0,
    attendees: [],
  })
  if (!isTrip) {
    return [{ day: 1, date: startDate, activities: sortStops(activities).map(toStop) }]
  }
  // A day keeps the number the organiser gave it, so an empty day 2 does not
  // turn day 3 into day 2; its date comes from the trip's when no stop has a time.
  const start = startDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate) : null
  return groupStopsByDay(activities, timeZone).map((group, index) => {
    const number = group.number ?? index + 1
    const fromStart =
      start && group.number ? new Date(Number(start[1]), Number(start[2]) - 1, Number(start[3]) + group.number - 1) : null
    const date = group.date ?? fromStart
    return {
      day: number,
      date: date ? date.toDateString() : null,
      activities: group.stops.map(toStop),
    }
  })
}
