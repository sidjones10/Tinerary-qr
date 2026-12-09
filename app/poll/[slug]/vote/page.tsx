import type { Metadata } from "next"
import { Suspense } from "react"
import { PollBallot } from "@/components/poll-ballot"

export const metadata: Metadata = {
  title: "Vote — Tinerary",
  // The address carries a personal signed link: keep it out of search and referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

/** Where the emailed link lands. No account: the signature in the link is the proof. */
export default async function VotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return (
    <Suspense fallback={<div className="brand-page min-h-screen" />}>
      <PollBallot slug={slug} />
    </Suspense>
  )
}
