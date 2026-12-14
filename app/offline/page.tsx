import type { Metadata } from "next"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { WifiOff } from "lucide-react"
import { OFFLINE_LINE } from "@/lib/android-app"

export const metadata: Metadata = {
  title: "offline · tinerary",
  description: OFFLINE_LINE,
}

/** Story 106: what the service worker shows when a page can't load. */
export default function OfflinePage() {
  return (
    <main className="brand-page flex min-h-[100dvh] flex-col items-center justify-center gap-6 px-6 text-center lowercase">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-tint text-brand-ink">
        <WifiOff className="h-10 w-10" aria-hidden="true" />
      </div>
      <h1 className="brand-heading brand-text-heading max-w-sm [overflow-wrap:anywhere]">{OFFLINE_LINE}</h1>
      <Button asChild className="min-h-[44px]">
        <Link href="/">try again</Link>
      </Button>
    </main>
  )
}
