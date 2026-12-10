import type { Metadata } from "next"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { WifiOff } from "lucide-react"

export const metadata: Metadata = {
  title: "Offline · Tinerary",
  description: "You're offline. Reconnect to keep planning your trips.",
}

export default function OfflinePage() {
  return (
    <main className="brand-page flex min-h-[100dvh] flex-col items-center justify-center gap-6 px-6 text-center lowercase">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-tint text-brand-ink">
        <WifiOff className="h-10 w-10" aria-hidden="true" />
      </div>
      <div className="space-y-2">
        <h1 className="brand-heading brand-text-heading">you&rsquo;re offline</h1>
        <p className="max-w-sm text-sm text-brand-muted">
          tinerary needs an internet connection to load this page. check your network and try again.
        </p>
      </div>
      <Button asChild>
        <Link href="/">try again</Link>
      </Button>
    </main>
  )
}
