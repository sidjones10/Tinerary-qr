"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { PageHeader } from "@/components/page-header"
import { PaywallGate } from "@/components/paywall-gate"
import { TransactionsContent } from "./transactions-content"

export default function TransactionsPage() {
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />
      <main className="flex-1">
        <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto">
          <Link href="/business-profile" className="mb-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Business Hub
          </Link>
          <PageHeader
            title="Transactions & Commission"
            description="Track bookings, commissions, and revenue from Tinerary transactions."
          />
          <PaywallGate gate="transactions">
            <TransactionsContent />
          </PaywallGate>
        </div>
      </main>
    </div>
  )
}
