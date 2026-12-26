"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/providers/auth-provider"
import { Loader2 } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { SignedInHome } from "@/components/home/signed-in-home"
import { useFirstScreen } from "@/hooks/use-first-screen"

export default function DashboardPage() {
  const { user, isLoading, refreshSession } = useAuth()
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const [authChecked, setAuthChecked] = useState(false)
  // Story 119: opening the app may lead on to their next plan, or discover.
  const showHome = useFirstScreen(mounted && !isLoading ? user : null)

  useEffect(() => {
    setMounted(true)
  }, [])

  // After mounting, give auth state time to settle, then check
  useEffect(() => {
    if (!mounted) return

    // If still loading auth, wait
    if (isLoading) return

    // If we have a user, we're good
    if (user) {
      setAuthChecked(true)
      return
    }

    // No user yet - try refreshing session once (handles race condition after OAuth callback)
    const checkAuth = async () => {
      await refreshSession()
      // Small delay to let state update
      setTimeout(() => {
        setAuthChecked(true)
      }, 100)
    }

    checkAuth()
  }, [mounted, isLoading, user, refreshSession])

  // Redirect to auth if confirmed no user
  useEffect(() => {
    if (authChecked && !user) {
      router.push("/auth?redirectTo=/dashboard")
    }
  }, [authChecked, user, router])

  // Show loading while checking auth
  if (!mounted || isLoading || (!user && !authChecked)) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand-ink" />
      </div>
    )
  }

  if (!user || !showHome) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand-ink" />
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <AppHeader />
      <SignedInHome userId={user.id} />
    </div>
  )
}
