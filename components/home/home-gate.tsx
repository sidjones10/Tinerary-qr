"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { HomeLanding } from "@/components/home-landing"
import { SignedInHome } from "@/components/home/signed-in-home"
import type { FeaturedCard } from "@/lib/homepage"
import { useAuth } from "@/providers/auth-provider"

/**
 * Story 98: signed-in visitors who open "/" get their own home. Without a
 * session cookie the homepage shows at once; with one, a spinner shows until
 * the account is confirmed, so a signed-in person never sees the homepage
 * flash first.
 */
export function HomeGate({ maybeSignedIn, initialFeatured }: { maybeSignedIn: boolean; initialFeatured: FeaturedCard[] | null }) {
  const { user, isLoading } = useAuth()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  if (mounted && !isLoading && user) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <SignedInHome userId={user.id} />
      </div>
    )
  }

  if (maybeSignedIn && (!mounted || isLoading)) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="loading" />
      </div>
    )
  }

  return <HomeLanding initialFeatured={initialFeatured} />
}
