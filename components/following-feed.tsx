"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { getFollowingTrips } from "@/lib/author-profile"
import { TripCard, type TripCardData } from "@/components/trip-card"

/** The feed's "Following" tab: published trips from authors this person follows. */
export function FollowingFeed({ userId }: { userId: string }) {
  const [state, setState] = useState<{ following: number; trips: TripCardData[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    getFollowingTrips(userId)
      .then((result) => !cancelled && setState(result))
      .catch(() => !cancelled && setState({ following: 0, trips: [] }))
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!state) {
    return (
      <p role="status" className="brand-page py-12 text-center text-brand-muted">
        Loading trips from people you follow…
      </p>
    )
  }

  if (state.trips.length === 0) {
    return (
      <div className="brand-page brand-card-flat mx-auto max-w-xl p-8 text-center">
        <h2 className="brand-heading text-2xl">
          {state.following === 0 ? "You’re not following anyone yet" : "Nothing published yet"}
        </h2>
        <p className="mt-2 text-brand-muted">
          {state.following === 0
            ? "Follow an author from their profile and their trips show up here."
            : "The people you follow haven’t published a trip yet."}
        </p>
        <Link href="/discover" className="btn-brand mt-5">
          Find authors
        </Link>
      </div>
    )
  }

  return (
    <div className="brand-page grid grid-cols-1 gap-6 bg-transparent md:grid-cols-2 lg:grid-cols-3">
      {state.trips.map((trip) => (
        <TripCard key={trip.id} trip={trip} headingLevel="h2" />
      ))}
    </div>
  )
}
