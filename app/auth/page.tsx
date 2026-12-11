"use client"

import type React from "react"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
// import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import EmailAuthForm from "@/components/email-auth-form"
// Phone auth archived — will re-enable when phone provider is added
// import { PhoneLoginForm } from "@/components/phone-login-form"
import { Loader2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { useSearchParams } from "next/navigation"
import { useAuth } from "@/providers/auth-provider"
import { AppHeader } from "@/components/app-header"
import { SignInLinkForm } from "@/components/sign-in-link-form"

export default function AuthPage() {
  const [mounted, setMounted] = useState(false)
  const searchParams = useSearchParams()
  const { user, isLoading } = useAuth()
  const router = useRouter()

  const message = searchParams?.get("message")
  const redirectTo = searchParams?.get("redirectTo")

  useEffect(() => {
    setMounted(true)
  }, [])

  // Redirect authenticated users to dashboard
  useEffect(() => {
    if (mounted && !isLoading && user) {
      router.push(redirectTo || "/dashboard")
    }
  }, [user, isLoading, redirectTo, router, mounted])

  // Prevent hydration mismatch - show loading during initial mount
  if (!mounted || isLoading) {
    return (
      <div className="brand-page flex min-h-screen items-center justify-center !bg-[var(--brand-tint)] p-4" role="status" aria-label="loading">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  // Don't render auth form if user is already logged in
  if (user) {
    return null
  }

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
      <AppHeader />
      <div className="flex flex-1 items-center justify-center p-4">
      <Card className="brand-card w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center normal-case"><span className="brand-wordmark text-3xl">Tinerary</span></CardTitle>
          <CardDescription className="text-center">
            sign in to tinerary
          </CardDescription>
        </CardHeader>
        <CardContent>
          {message && (
            <Alert className="mb-4">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}

          {redirectTo && (
            <Alert className="mb-4">
              <AlertDescription>sign in to open this page</AlertDescription>
            </Alert>
          )}

          {/* Phone auth tab archived — will re-enable when phone provider is added */}
          <SignInLinkForm next={redirectTo} />
          <EmailAuthForm />
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
