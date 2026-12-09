"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"

interface Source {
  source_id: string
  source_title: string
  author_name: string | null
}

/** "Stolen from [author]" with a link back to the original trip. */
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

  return (
    <p className={`text-sm ${className}`}>
      Stolen from{" "}
      <Link href={`/event/${source.source_id}`} className="font-semibold underline underline-offset-4">
        {source.author_name || "the original trip"}
      </Link>
    </p>
  )
}
