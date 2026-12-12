import Link from "next/link"
import { Compass, Lock, Plus } from "lucide-react"
import { AppHeader } from "@/components/app-header"

function Shell({ icon, heading, line, children }: { icon: "compass" | "lock"; heading: string; line: React.ReactNode; children?: React.ReactNode }) {
  const Icon = icon === "lock" ? Lock : Compass
  return (
    <div className="brand-page flex min-h-[100dvh] flex-col lowercase">
      <AppHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-tint">
          <Icon className="h-8 w-8 text-brand-ink" aria-hidden="true" />
        </div>
        <h1 className="brand-heading brand-text-heading mt-6">{heading}</h1>
        <p className="mt-2 max-w-md text-sm text-brand-muted">{line}</p>
        {children}
        <Link href="/start" className="btn-brand mt-8 inline-flex min-h-12 items-center gap-2 px-6">
          <Plus className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
          start something
        </Link>
      </main>
    </div>
  )
}

/**
 * What a trip or event link shows when no plan ever had it. Story 89: it
 * never says the plan is gone; only the page below does, for a plan that is.
 */
export function TripNotFound() {
  return <Shell icon="compass" heading="we can’t find that trip" line="check the link for a typo, or ask whoever sent it to send it again." />
}

/** A link to a plan its maker removed. The only place the site says "deleted". */
export function TripDeleted() {
  return <Shell icon="compass" heading="this plan was deleted" line="the person who made it deleted it." />
}

/**
 * The readable address of a plan that is private now (story 89), for anyone
 * not on the plan. Says whose it is and nothing else about it.
 */
export function TripPrivateNow({ ownerName, signInHref }: { ownerName: string | null; signInHref: string }) {
  const name = ownerName?.trim()
  // A name renders exactly as its owner typed it.
  const who = name ? <span className="normal-case">{name}</span> : "whoever made it"
  return (
    <Shell icon="lock" heading="this plan is private now" line={<>ask {who} for their link.</>}>
      <p className="mt-4 text-sm text-brand-muted">
        on it already?{" "}
        <Link href={signInHref} className="font-semibold text-brand-ink underline underline-offset-[3px]">
          sign in
        </Link>
      </p>
    </Shell>
  )
}
