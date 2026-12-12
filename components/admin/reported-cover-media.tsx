"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"

interface Media {
  id: string
  url: string
  position: number
  under_review: boolean
}

/**
 * Story 66: the photos a reported plan shows on discover. While the report
 * is pending they are off discover. "dismiss" or "mark reviewed" puts them
 * back; "remove these photos" deletes them (files too) and is audit logged.
 */
export function ReportedCoverMedia({ tripId, onRemoved }: { tripId: string; onRemoved: () => void }) {
  const [media, setMedia] = useState<Media[] | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<"idle" | "removing" | "failed">("idle")

  useEffect(() => {
    let cancelled = false
    setMedia(null)
    setConfirming(false)
    fetch(`/api/admin/itineraries/${encodeURIComponent(tripId)}/cover-media`)
      .then((r) => r.json())
      .then((data) => !cancelled && setMedia(Array.isArray(data?.media) ? data.media : []))
      .catch(() => !cancelled && setMedia([]))
    return () => {
      cancelled = true
    }
  }, [tripId])

  if (!media || media.length === 0) return null
  const reviewing = media.some((m) => m.under_review)

  const remove = async () => {
    setState("removing")
    const response = await fetch(`/api/admin/itineraries/${encodeURIComponent(tripId)}/cover-media`, { method: "DELETE" }).catch(() => null)
    if (!response?.ok) return setState("failed")
    setMedia([])
    setState("idle")
    onRemoved()
  }

  return (
    <div data-reported-cover-media>
      <p className="text-xs font-medium text-[#2c2420]/40">discover photos</p>
      <p className="mt-0.5 text-sm text-[#2c2420]/70">
        {reviewing ? "off discover until this report is closed. dismiss or mark reviewed to put them back." : "on discover."}
      </p>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {media.map((m) => (
          <li key={m.id} className="aspect-[3/4] overflow-hidden rounded-lg border border-[#2c2420]/10 bg-[#2c2420]/5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.url} alt={`photo ${m.position + 1}`} className="h-full w-full object-cover" />
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        {confirming ? (
          <>
            <Button variant="destructive" size="sm" onClick={remove} disabled={state === "removing"}>
              {state === "removing" ? "removing…" : `yes, remove ${media.length} photo${media.length === 1 ? "" : "s"} for good`}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirming(false)} disabled={state === "removing"}>
              keep them
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)} className="text-red-600 hover:bg-red-50">
            remove these photos…
          </Button>
        )}
      </div>
      {confirming && (
        <p className="mt-1 text-xs text-[#2c2420]/60">the files are deleted and can't be brought back. the plan itself stays.</p>
      )}
      {state === "failed" && <p className="mt-1 text-xs text-red-600">that didn't work. try again.</p>}
    </div>
  )
}
