"use client"

import { useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { SiteHeader } from "@/components/site/site-header"
import { Loader2 } from "lucide-react"
import { useAuth } from "@/providers/auth-provider"
import { DiscoveryFeed } from "@/components/discovery-feed"
import { useTranslation } from "react-i18next"

export default function DiscoverPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, isLoading: authLoading } = useAuth()
  const isGuestMode = searchParams?.get("guest") === "true"
  const { t } = useTranslation()

  // If user is logged in and not in guest mode, redirect to home
  useEffect(() => {
    if (!authLoading && user && !isGuestMode) {
      router.replace("/")
    }
  }, [user, authLoading, isGuestMode, router])

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const isGuest = !user

  return (
    <div className="brand-page min-h-screen">
      <SiteHeader />

      {/* Soft guest notice — no counter, no hard wall */}
      {isGuest && (
        <div className="bg-amber-50 dark:bg-amber-900/10 border-b border-amber-100 dark:border-amber-900/20">
          <div className="container mx-auto px-4 py-2 text-center text-sm text-amber-900/80 dark:text-amber-200/70">
            You're browsing as a guest.{" "}
            <Link href="/auth?tab=signup" className="inline-block py-2 font-medium underline underline-offset-2">
              Create an account
            </Link>{" "}
            to save itineraries and follow{" "}
            <Link href="/about#auteur" className="inline-block py-2 underline decoration-dotted underline-offset-2">
              auteurs
            </Link>
            .
          </div>
        </div>
      )}

      {/* Discovery feed — open scroll for everyone */}
      <main className="container mx-auto px-4 py-4">
        <h1 className="sr-only">{t("discover.title")}</h1>
        <DiscoveryFeed />
      </main>
    </div>
  )
}
