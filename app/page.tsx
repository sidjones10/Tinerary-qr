"use client"

import { useEffect, useState } from "react"
import { FeedPage } from "@/components/feed-page"
import { AppHeader } from "@/components/app-header"
import { HomeLanding } from "@/components/home-landing"
import { useAuth } from "@/providers/auth-provider"
import { Loader2 } from "lucide-react"

export default function HomePage() {
  const { user, isLoading } = useAuth()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted || isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (user) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="container mx-auto px-4 py-6">
          <FeedPage />
        </main>
      </div>
    )
  }

  // Logged-out visitors get the product homepage.
  return <HomeLanding />
}
