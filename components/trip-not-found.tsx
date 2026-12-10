import Link from "next/link"
import { Compass, Plus } from "lucide-react"
import { AppHeader } from "@/components/app-header"

/** What a trip or event link shows when there is nothing behind it. */
export function TripNotFound() {
  return (
    <div className="brand-page flex min-h-[100dvh] flex-col lowercase">
      <AppHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-tint">
          <Compass className="h-8 w-8 text-brand-ink" aria-hidden="true" />
        </div>
        <h1 className="brand-heading brand-text-heading mt-6">we can&rsquo;t find that trip</h1>
        <p className="mt-2 max-w-md text-sm text-brand-muted">
          the link may be mistyped, or the person who made it deleted it.
        </p>
        <Link href="/start" className="btn-brand mt-8 inline-flex min-h-12 items-center gap-2 px-6">
          <Plus className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
          start something
        </Link>
      </main>
    </div>
  )
}
