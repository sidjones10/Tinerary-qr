import Link from "next/link"
import type { Metadata } from "next"
import { Compass, Home, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AppHeader } from "@/components/app-header"

export const metadata: Metadata = {
  title: "Not found",
  description: "This page doesn't exist — or the trip behind it is private.",
  robots: { index: false, follow: false },
}

export default function NotFound() {
  return (
    <div className="brand-page flex min-h-[100dvh] flex-col lowercase">
      <AppHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-tint">
        <Compass className="h-8 w-8 text-brand-ink" aria-hidden="true" />
      </div>

      <h1 className="brand-heading brand-text-heading mt-6">
        this one&rsquo;s off the map
      </h1>
      <p className="mt-2 max-w-md text-sm text-brand-muted">
        the page you&rsquo;re looking for doesn&rsquo;t exist. if someone sent
        you a link to a trip or event, it may have been made private or deleted.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Button asChild>
          <Link href="/">
            <Home className="mr-2 h-4 w-4" aria-hidden="true" />
            back home
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/discover">
            <Search className="mr-2 h-4 w-4" aria-hidden="true" />
            discover
          </Link>
        </Button>
      </div>
      </main>
    </div>
  )
}
