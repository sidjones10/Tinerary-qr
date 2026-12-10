"use client"

import { Suspense } from "react"
import { AppHeader } from "@/components/app-header"
import { ExploreView } from "@/components/explore/explore-view"
import { useAuth } from "@/providers/auth-provider"

/**
 * /explore: where you look for something specific. Discover is the feed you
 * scroll; this is search, the six interests, and the places people have
 * shared trips for. Anyone can read it.
 */
export default function ExplorePage() {
  const { user } = useAuth()

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <AppHeader />
      <Suspense fallback={null}>
        <ExploreView viewerId={user?.id ?? null} />
      </Suspense>
    </div>
  )
}
