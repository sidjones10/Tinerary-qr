"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { GROWTH_EVENT_LABELS, GROWTH_EVENT_ORDER, pivotWeekly, type WeeklyRow } from "@/lib/growth"

interface TripRow {
  itinerary_id: string
  title: string | null
  shares: number
  opens: number
  opens_per_share: number | null
  guest_rsvps: number
  saves: number
  steals: number
  referred_signups: number
}

/**
 * Internal: is the trip link spreading? The admin guard on this section keeps
 * it to admin accounts, and the database functions refuse anyone else.
 */
export default function GrowthPage() {
  const [weekly, setWeekly] = useState<WeeklyRow[] | null>(null)
  const [trips, setTrips] = useState<TripRow[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    const supabase = createClient()
    Promise.all([supabase.rpc("growth_weekly_counts", { p_weeks: 8 }), supabase.rpc("growth_by_trip")]).then(
      ([w, t]) => {
        if (w.error || t.error) {
          setError("Couldn't load the numbers. Refresh to try again.")
          return
        }
        setWeekly((w.data as WeeklyRow[]) ?? [])
        setTrips((t.data as TripRow[]) ?? [])
      },
    )
  }, [])

  const weeks = weekly ? pivotWeekly(weekly) : []

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Growth</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Shares, opens, guest RSVPs, saves, steals and referred sign-ups. Weeks start on Monday (UTC). Counted in
        Tinerary&apos;s own database; no third-party trackers.
      </p>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {error}
        </p>
      )}

      <h2 className="mt-8 text-lg font-semibold">Weekly counts</h2>
      <div className="mt-3 overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="px-3 py-2">Week of</th>
              {GROWTH_EVENT_ORDER.map((type) => (
                <th key={type} scope="col" className="px-3 py-2 text-right">
                  {GROWTH_EVENT_LABELS[type]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weekly === null && !error && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Loading…</td>
              </tr>
            )}
            {weekly !== null && weeks.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                  Nothing recorded in the last 8 weeks yet.
                </td>
              </tr>
            )}
            {weeks.map((row) => (
              <tr key={row.week} className="border-b last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-medium">{row.week}</th>
                {GROWTH_EVENT_ORDER.map((type) => (
                  <td key={type} className="px-3 py-2 text-right tabular-nums">{row.counts[type] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10 text-lg font-semibold">By trip (all time)</h2>
      <div className="mt-3 overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="px-3 py-2">Trip</th>
              <th scope="col" className="px-3 py-2 text-right">Shares</th>
              <th scope="col" className="px-3 py-2 text-right">Opens</th>
              <th scope="col" className="px-3 py-2 text-right">Opens per share</th>
              <th scope="col" className="px-3 py-2 text-right">Guest RSVPs</th>
              <th scope="col" className="px-3 py-2 text-right">Saves</th>
              <th scope="col" className="px-3 py-2 text-right">Steals</th>
              <th scope="col" className="px-3 py-2 text-right">Referred sign-ups</th>
            </tr>
          </thead>
          <tbody>
            {trips !== null && trips.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">No trip activity yet.</td>
              </tr>
            )}
            {(trips ?? []).map((trip) => (
              <tr key={trip.itinerary_id} className="border-b last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  <Link href={`/event/${trip.itinerary_id}`} className="underline underline-offset-2">
                    {trip.title || "Untitled"}
                  </Link>
                </th>
                <td className="px-3 py-2 text-right tabular-nums">{trip.shares}</td>
                <td className="px-3 py-2 text-right tabular-nums">{trip.opens}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {trip.opens_per_share === null ? "–" : Number(trip.opens_per_share).toFixed(2)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{trip.guest_rsvps}</td>
                <td className="px-3 py-2 text-right tabular-nums">{trip.saves}</td>
                <td className="px-3 py-2 text-right tabular-nums">{trip.steals}</td>
                <td className="px-3 py-2 text-right tabular-nums">{trip.referred_signups}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Opens per share shows “–” when a trip has opens but no recorded share taps (the link was pasted by hand).
      </p>
    </div>
  )
}
