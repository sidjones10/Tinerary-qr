"use client"

import { useState, useEffect } from "react"
import { OnboardingFlow } from "@/components/onboarding-flow"
import { fetchProfileName } from "@/lib/profile-name"
import { useAuth } from "@/providers/auth-provider"

interface OnboardingWrapperProps {
  children: React.ReactNode
}

export function OnboardingWrapper({ children }: OnboardingWrapperProps) {
  const { user } = useAuth()
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [loading, setLoading] = useState(true)
  const [userName, setUserName] = useState<string>()

  useEffect(() => {
    const checkOnboarding = async () => {
      if (!user) {
        setLoading(false)
        return
      }

      try {
        setUserName(await fetchProfileName(user.id))
      } catch {
        // No name is fine: the flow greets them without one.
      }

      setLoading(false)
    }

    checkOnboarding()
  }, [user])

  if (loading) {
    return <>{children}</>
  }

  if (showOnboarding && user) {
    return (
      <>
        <OnboardingFlow
          userId={user.id}
          userName={userName}
          onComplete={() => setShowOnboarding(false)}
        />
        {children}
      </>
    )
  }

  return <>{children}</>
}
