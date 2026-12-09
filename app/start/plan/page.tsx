import type { Metadata } from "next"
import { Suspense } from "react"
import { PlanEditor } from "@/components/start/plan-editor"

export const metadata: Metadata = {
  title: "Your plan | Tinerary",
  description: "Rename, reorder or delete stops, then send one link to the group chat.",
}

/** Step 3 of 3. */
export default function PlanPage() {
  return (
    <Suspense fallback={<div className="brand-page min-h-screen" />}>
      <PlanEditor />
    </Suspense>
  )
}
