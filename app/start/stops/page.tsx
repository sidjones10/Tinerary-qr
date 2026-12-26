import type { Metadata } from "next"
import { Suspense } from "react"
import { StopsEditor } from "@/components/start/stops-editor"

export const metadata: Metadata = {
  title: "Edit stops | Tinerary",
  description: "Add stops to a plan you co-host, or change the ones there.",
}

/** Story 118: a co-host's editor. Stops only. */
export default function StopsPage() {
  return (
    <Suspense fallback={<div className="brand-page min-h-screen" />}>
      <StopsEditor />
    </Suspense>
  )
}
