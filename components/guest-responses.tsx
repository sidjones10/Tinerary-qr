"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { GUEST_RESPONSES, type GuestResponse } from "@/lib/guest-identity"

interface Row {
  id: string
  first_name: string
  response: GuestResponse
  updated_at: string
}

/**
 * The organiser's view of who answered through the shared link without an
 * account. Row-level security only returns rows for the trip's owner.
 */
export function GuestResponses({ tripId }: { tripId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .from("guest_rsvps")
      .select("id, first_name, response, updated_at")
      .eq("itinerary_id", tripId)
      .order("updated_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setRows((data as Row[] | null) ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [tripId])

  if (!rows || rows.length === 0) return null

  return (
    <section aria-label="Responses from the shared link" className="rounded-xl border bg-card p-4">
      <h3 className="font-semibold">Responses from your link</h3>
      <p className="text-sm text-muted-foreground">People who answered without an account.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {GUEST_RESPONSES.map((group) => {
          const people = rows.filter((r) => r.response === group.value)
          return (
            <div key={group.value}>
              <p className="text-sm font-medium">
                {group.label} ({people.length})
              </p>
              <ul className="mt-1 text-sm text-muted-foreground">
                {people.map((p) => (
                  <li key={p.id}>{p.first_name}</li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
