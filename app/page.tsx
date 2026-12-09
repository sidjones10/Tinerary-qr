"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { FeedPage } from "@/components/feed-page"
import { AppHeader } from "@/components/app-header"
import { FoundersListSignup } from "@/components/founders-list-signup"
import { useAuth } from "@/providers/auth-provider"
import { SiteFooter } from "@/components/site/site-footer"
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

  // Homepage for logged-out visitors.
  return (
    <div className="min-h-screen flex flex-col bg-brand">
      <header className="px-6 sm:px-10 py-6 flex items-center justify-between text-sm font-semibold">
        <span className="text-lg font-bold">Tinerary</span>
        <nav className="flex items-center gap-5">
          <Link href="/browse" className="hover:underline">Browse</Link>
          <Link href="/auteurs" className="hover:underline hidden sm:inline">Auteurs</Link>
          <Link href="/journal" className="hover:underline hidden sm:inline">Journal</Link>
          <Link href="/auth" className="hover:underline">Sign in</Link>
        </nav>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 sm:px-10 py-16">
        <div className="w-full max-w-3xl text-center">
          <h1 className="brand-heading text-4xl sm:text-6xl mb-8">
            Travel with a point of view.
          </h1>

          <p className="text-lg sm:text-xl leading-relaxed max-w-xl mx-auto mb-10">
            Tinerary is a taste-driven travel platform — authored, attributed, and shareable.
          </p>

          <FoundersListSignup source="homepage" tone="brand" placeholder="you@example.com" />
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
