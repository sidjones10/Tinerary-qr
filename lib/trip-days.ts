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
  // turn day 3 into day 2. Its date is a plain calendar date, "YYYY-MM-DD",
  // counted from the trip's start date when the organiser named the day, so
  // the day labels and the header read the same value (story 84).
  const start = startDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate) : null
  return groupStopsByDay(activities, timeZone, startDate).map((group, index) => {
    const number = group.number ?? index + 1
    const date = group.date
      ? isoDay(group.date.getFullYear(), group.date.getMonth() + 1, group.date.getDate())
      : start && group.number
        ? addDays(`${start[1]}-${start[2]}-${start[3]}`, group.number - 1)
        : null
    return {
      day: number,
      date,
      activities: group.stops.map(toStop),
    }
  })
}

const pad = (n: number) => String(n).padStart(2, "0")
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

function addDays(iso: string, by: number): string {
  const [y, m, d] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + by))
  return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}
