"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Pencil } from "lucide-react"
import { COHOST_COPY, COHOST_PARAM, cohostLine, stopsHref } from "@/lib/cohosts"
import { EXTRAS_PILL } from "./extras-styles"

/**
 * Story 118, above the stops: the way in for a co-host. Someone who opened the
 * link in a co-host's email signed out is asked to sign in.
 */
export function CohostBar({ tripId, owner, cohost, signedIn }: { tripId: string; owner: string; cohost: boolean; signedIn: boolean }) {
  const [signInHref, setSignInHref] = useState<string | null>(null)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has(COHOST_PARAM)) {
      setSignInHref(`/auth?redirectTo=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    }
  }, [])

  const box = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-[18px] border-2 border-brand-ink bg-brand-tint px-4 py-3"
  if (cohost) {
    return (
      <div data-cohost-bar className={box}>
        <p className="min-w-0 flex-[1_1_180px] text-sm font-semibold leading-5">{COHOST_COPY.you}</p>
        <Link href={stopsHref(tripId)} className={EXTRAS_PILL}>
          <Pencil className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
          {COHOST_COPY.edit}
        </Link>
      </div>
    )
  }
  if (!signInHref) return null
  return (
    <div data-cohost-bar className={box}>
      <p className="as-typed min-w-0 flex-[1_1_180px] text-sm font-semibold leading-5">
        {signedIn ? "this link is for a co-host. to edit, sign in with the email it was sent to." : cohostLine(owner)}
      </p>
      {!signedIn && (
        <Link href={signInHref} className={EXTRAS_PILL}>
          {COHOST_COPY.signIn}
        </Link>
      )}
    </div>
  )
}
