"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"

import { stolenFromHref } from "@/lib/trip-delete"

interface Source {
  source_id: string | null
  source_title: string | null
  author_id: string | null
  author_name: string | null
}

/**
 * "Stolen from [author]" with a link back to the original trip, or to the
 * author's profile once the original has been deleted.
 */
export function StolenFromCredit({ tripId, className = "" }: { tripId: string; className?: string }) {
  const [source, setSource] = useState<Source | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .rpc("itinerary_stolen_from", { p_itinerary_id: tripId })
      .then(({ data }) => {
        const row = Array.isArray(data) ? data[0] : data
        if (!cancelled && row) setSource(row as Source)
      })
    return () => {
      cancelled = true
    }
  }, [tripId])

  if (!source) return null
  const href = stolenFromHref(source)
  if (!href) return null

  return (
    <p className={`text-sm ${className}`}>
      Stolen from{" "}
      <Link href={href} className="font-semibold underline underline-offset-4">
        {source.author_name || "the original trip"}
      </Link>
    </p>
  )
}
