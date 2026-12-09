import Link from "next/link"
import { stealHref } from "@/lib/steal"

/**
 * The one way to make someone else's trip yours. Stays pinned to the bottom
 * of the trip page; it is part of the page, not a pop-up.
 */
export function StealTripBar({
  tripId,
  scratchHref = "/start",
  noun = "trip",
}: {
  tripId: string
  scratchHref?: string
  noun?: "trip" | "event"
}) {
  return (
    <div className="brand-page fixed inset-x-0 bottom-0 z-30 border-t-2 border-brand-ink">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-x-6 gap-y-1 px-4 py-3 sm:flex-row sm:justify-between">
        <Link href={stealHref(tripId)} className="btn-brand w-full sm:w-auto sm:min-w-[260px]">
          Steal this {noun}
        </Link>
        <Link
          href={scratchHref}
          className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold lowercase underline underline-offset-4"
        >
          Start from scratch
        </Link>
      </div>
    </div>
  )
}
