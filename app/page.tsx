"use client"

import { useEffect, useState } from "react"
import { SignedInHome } from "@/components/home/signed-in-home"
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
        <SignedInHome userId={user.id} />
      </div>
    )
  }

  // Logged-out visitors get the product homepage.
  return <HomeLanding />
}
