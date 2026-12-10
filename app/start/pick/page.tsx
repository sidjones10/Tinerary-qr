import type { Metadata } from "next"
import { Suspense } from "react"
import { StarterPicker } from "@/components/start/starter-picker"

export const metadata: Metadata = {
  title: "Pick a starter | Tinerary",
  description: "Ready-made trips and events. Rename, reorder or delete anything after.",
}

/** Step 2 of 3. */
export default function PickStarterPage() {
  return (
    <Suspense fallback={<div className="brand-page min-h-screen" />}>
      <StarterPicker />
    </Suspense>
  )
}
