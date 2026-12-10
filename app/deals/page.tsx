"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { SpecialDeals } from "@/components/special-deals"
import { AppHeader } from "@/components/app-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export default function DealsPage() {
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />

      <main className="flex-1">
        <div className="container px-4 py-6 md:py-10">
          <Link href="/explore" className="mb-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Explore
          </Link>

          <div className="flex items-center gap-3 mb-6">
            <h1 className="brand-heading brand-text-title">Special Deals</h1>
            <Badge variant="secondary" className="bg-brand-tint text-brand-ink border-0">
              Now on Explore
            </Badge>
          </div>
          <p className="text-muted-foreground mb-8">
            Deals have moved to the <Link href="/explore" className="text-primary font-medium hover:underline">Explore page</Link> for a better experience. You can still view all deals below.
          </p>

          <div className="space-y-10">
            <SpecialDeals />
          </div>

          <div className="mt-8 text-center">
            <Button asChild className="">
              <Link href="/explore">Browse all on Explore</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  )
}
