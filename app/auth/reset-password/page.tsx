"use client"

import { AppHeader } from "@/components/app-header"
import type React from "react"
import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, CheckCircle } from "lucide-react"
import { toast } from "@/hooks/use-toast"
import { createClient } from "@/lib/supabase-client"
import { codeHref } from "@/lib/two-step"

export default function ResetPasswordPage() {
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [isValidSession, setIsValidSession] = useState(false)
  const [resetComplete, setResetComplete] = useState(false)

  const supabase = createClient()

  useEffect(() => {
    // Check if we have a valid session for password reset
    const checkSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (session) {
        // With two-step sign-in on, a new password needs the code first.
        const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        if (level?.nextLevel === "aal2" && level.currentLevel !== "aal2") {
          window.location.replace(codeHref("/auth/reset-password"))
          return
        }
      }
      setIsValidSession(!!session)
    }

    checkSession()
  }, [])

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!password || !confirmPassword) {
      toast({
        title: "Missing Information",
        description: "Please fill in both password fields",
        variant: "destructive",
      })
      return
    }

    if (password !== confirmPassword) {
      toast({
        title: "Password Mismatch",
        description: "Passwords do not match",
        variant: "destructive",
      })
      return
    }

    if (password.length < 6) {
      toast({
        title: "Password Too Short",
        description: "Password must be at least 6 characters long",
        variant: "destructive",
      })
      return
    }

    setIsLoading(true)

    try {
      const { error } = await supabase.auth.updateUser({
        password: password,
      })

      if (error) {
        throw error
      }

      setResetComplete(true)
      toast({
        title: "Password Updated",
        description: "Your password has been successfully updated",
      })

      // Redirect to dashboard after a delay
      setTimeout(() => {
        if (typeof window !== "undefined") {
          window.location.href = "/dashboard"
        }
      }, 2000)
    } catch (error: any) {
      console.error("Password reset error:", error)
      toast({
        title: "Reset Failed",
        description: error.message || "Please try again",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  if (!isValidSession) {
    return (
      <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
        <AppHeader />
        <div className="flex flex-1 items-center justify-center p-4">
        <Card className="brand-card w-full max-w-md">
          <CardContent className="pt-6">
            <Alert variant="destructive">
              <AlertDescription>Invalid or expired reset link. Please request a new password reset.</AlertDescription>
            </Alert>
            <div className="mt-4">
              <Button
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.location.href = "/auth"
                  }
                }}
                className="w-full"
              >
                Back to Sign In
              </Button>
            </div>
          </CardContent>
        </Card>
        </div>
      </div>
    )
  }

  if (resetComplete) {
    return (
      <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
        <AppHeader />
        <div className="flex flex-1 items-center justify-center p-4">
        <Card className="brand-card w-full max-w-md">
          <CardContent className="pt-6">
            <div className="text-center space-y-4">
              <CheckCircle className="h-12 w-12 text-primary mx-auto" />
              <h2 className="text-xl font-semibold">Password Updated!</h2>
              <p className="text-brand-muted">Your password has been successfully updated. Redirecting to dashboard...</p>
            </div>
          </CardContent>
        </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
      <AppHeader />
      <div className="flex flex-1 items-center justify-center p-4">
      <Card className="brand-card w-full max-w-md">
        <CardHeader>
          <CardTitle>Reset Password</CardTitle>
          <CardDescription>Enter your new password below</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">New Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                    className="pr-16"
                  placeholder="Enter new password (min 6 characters)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 h-11 -translate-y-1/2 px-3 text-sm underline underline-offset-4 hover:bg-transparent"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? "hide" : "show"}
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm New Password</Label>
              <Input
                id="confirmPassword"
                type={showPassword ? "text" : "password"}
                    className="pr-16"
                placeholder="Confirm your new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Updating password...
                </>
              ) : (
                "Update Password"
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
