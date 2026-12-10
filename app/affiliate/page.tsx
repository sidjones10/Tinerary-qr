"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { PageHeader } from "@/components/page-header"
import { PaywallGate } from "@/components/paywall-gate"
import { useAuth } from "@/providers/auth-provider"
import { AffiliateContent } from "./affiliate-content"
import { PHASE_2_ENABLED } from "@/lib/phase2"

export default function AffiliatePage() {
  const { user } = useAuth()

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />
      <main className="flex-1">
        <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
          <Link href="/pricing" className="mb-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Pricing
          </Link>
          <PageHeader
            title="Affiliate Marketing & Packing List Commerce"
            description="Earn through referral links, experience promotions, and auto-matched packing list product links."
          />
          <PaywallGate gate="affiliate">
            <AffiliateContent userId={user?.id} />
          </PaywallGate>
          <nav className="mt-10 border-t pt-6">
            <p className="text-xs text-muted-foreground mb-3">Related pages</p>
            <div className="flex flex-wrap items-center gap-2">
              {PHASE_2_ENABLED && (
                <>
                  <Link href="/creator" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline underline-offset-4">Creator Dashboard</Link>
                  <span className="text-muted-foreground">·</span>
                </>
              )}
              <Link href="/transactions" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline underline-offset-4">Transactions</Link>
            </div>
          </nav>
        </div>
      </main>
    </div>
  )
}
