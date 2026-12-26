"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { claimCohostInvites } from "@/lib/cohosts"
import { chooseScreen, isOpening } from "@/lib/first-screen"
import { fetchOpening, logAppOpen } from "@/lib/first-screen-data"
import { forgetWaitingFor, listWaiting } from "@/lib/pending-confirm"

/** Home shows after this long if the answer hasn't come. */
const GIVE_UP_MS = 4000

/** The app opens once per page load, signed in and signed out each. */
const opened = { signedIn: false, signedOut: false }

function takeOpening(who: keyof typeof opened): boolean {
  if (opened[who]) return false
  opened[who] = true
  const load = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  return !!load && isOpening(load.name, load.type)
}

/**
 * Story 119, for the signed-in home: true once home is what to show. When the
 * app was just opened and something else comes first, it goes there instead.
 */
export function useFirstScreen(user: { id: string; email?: string } | null): boolean {
  const router = useRouter()
  const [showHome, setShowHome] = useState(false)
  const userId = user?.id
  const email = user?.email

  useEffect(() => {
    if (!userId) return
    if (!takeOpening("signedIn")) {
      setShowHome(true)
      return
    }
    let done = false
    const finish = (opening: Awaited<ReturnType<typeof fetchOpening>>) => {
      if (done) return
      done = true
      // Signing in with the address is the tap those plans wait for (story 102).
      if (email) forgetWaitingFor(email)
      const { screen, href } = chooseScreen(opening, listWaiting().length)
      logAppOpen(screen)
      if (href) router.replace(href)
      else setShowHome(true)
    }
    const timer = setTimeout(() => finish(null), GIVE_UP_MS)
    // Story 118: a plan they were made a co-host of by email counts from now.
    claimCohostInvites()
      .catch(() => 0)
      .then(fetchOpening)
      .then(finish)
    return () => {
      done = true
      clearTimeout(timer)
    }
    // Once per person: a refreshed session is the same person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  return showHome
}

/** Signed out, the first screen is the homepage: only counted. */
export function useCountHomepageOpen(signedOut: boolean): void {
  useEffect(() => {
    if (signedOut && takeOpening("signedOut")) logAppOpen("homepage")
  }, [signedOut])
}
