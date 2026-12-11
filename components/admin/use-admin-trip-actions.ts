"use client"

import { useState } from "react"
import { toast } from "@/hooks/use-toast"
import {
  planDeleteTrip,
  planHideFromDiscover,
  planUnhideFromDiscover,
  type AdminTripTarget,
  type ConfirmPlan,
  type TripDataCounts,
} from "@/lib/admin-actions"

const UNKNOWN: TripDataCounts = { stops: null, answers: null, comments: null, photos: null, expenses: null, packing: null, saves: null, copies: null }

async function send(url: string, method: "POST" | "DELETE", body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const result = await res.json().catch(() => ({}))
  if (!res.ok || result.success === false) throw new Error(result.error || "that didn't work")
  return result
}

/**
 * Story 78: delete, hide from discover and unhide for a trip or event, each
 * behind the shared confirm. Used by the trips page and the reports page.
 * `reportId` ties the action to a report in the audit log.
 */
export function useAdminTripActions(onDone: () => void) {
  const [pending, setPending] = useState<{ plan: ConfirmPlan; trip: AdminTripTarget; reportId?: string } | null>(null)
  const [counting, setCounting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = async (trip: AdminTripTarget, kind: "delete" | "hide" | "unhide", reportId?: string) => {
    setError(null)
    if (kind === "hide") return setPending({ trip, reportId, plan: planHideFromDiscover(trip) })
    if (kind === "unhide") return setPending({ trip, reportId, plan: planUnhideFromDiscover(trip) })
    setPending({ trip, reportId, plan: planDeleteTrip(trip, UNKNOWN) })
    setCounting(true)
    try {
      const res = await fetch(`/api/admin/itineraries/${trip.id}`)
      if (res.ok) {
        const { counts, trip: fresh } = await res.json()
        const target = { ...trip, ...fresh }
        setPending((p) => (p && p.trip.id === trip.id ? { trip: target, reportId, plan: planDeleteTrip(target, counts) } : p))
      }
    } finally {
      setCounting(false)
    }
  }

  const onConfirm = async ({ typed, reason }: { typed: string; reason: string }) => {
    if (!pending) return
    const { plan, trip, reportId } = pending
    setBusy(true)
    setError(null)
    try {
      if (plan.kind === "delete_trip") {
        await send(`/api/admin/itineraries/${trip.id}`, "DELETE", { confirm: typed, reportId })
        toast({ title: "deleted", description: plan.target })
      } else {
        const hidden = plan.kind === "hide_from_discover"
        await send(`/api/admin/itineraries/${trip.id}/discover`, "POST", { hidden, reason, reportId })
        toast({ title: hidden ? "hidden from discover" : "back on discover", description: plan.target })
      }
      setPending(null)
      onDone()
    } catch (e: any) {
      setError(e.message || "that didn't work")
    } finally {
      setBusy(false)
    }
  }

  return {
    open,
    /** The trip the open confirm is about, if any. */
    pendingTrip: pending?.trip ?? null,
    dialog: {
      plan: pending?.plan ?? null,
      loading: counting,
      busy,
      error,
      onConfirm,
      onCancel: () => setPending(null),
    },
  }
}
