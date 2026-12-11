"use client"

import type React from "react"
import { useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, Mail, ArrowLeft, CheckCircle, ShieldAlert } from "lucide-react"
import { toast } from "@/hooks/use-toast"

export default function ForgotPasswordPage() {
  const searchParams = useSearchParams()
  const revoked = searchParams.get("revoked")
  const notice = searchParams.get("message")

  const [email, setEmail] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [emailSent, setEmailSent] = useState(false)

  const isRevoked = revoked === "true"
  const isAlreadyRevoked = revoked === "already"

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!email) {
      toast({
        title: "Email Required",
        description: "Please enter your email address",
        variant: "destructive",
      })
      return
    }

    setIsLoading(true)

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })

      const result = await res.json()

      if (!res.ok || !result.success) {
        throw new Error(result.message || "Failed to send reset email")
      }

      setEmailSent(true)
    } catch (error: any) {
      console.error("Forgot password error:", error)
      toast({
        title: "Error",
        description: error.message || "Something went wrong. Please try again.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  if (emailSent) {
    return (
      <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
        <AppHeader />
        <div className="flex flex-1 items-center justify-center p-4">
        <Card className="brand-card w-full max-w-md">
          <CardContent className="pt-6">
            <div className="text-center space-y-4">
              <CheckCircle className="h-12 w-12 text-primary mx-auto" />
              <h2 className="text-xl font-semibold">Check your email</h2>
              <p className="text-brand-muted">
                We sent a password reset link to <strong className="normal-case">{email}</strong>. Click the link in the email to reset your password.
              </p>
              <p className="text-sm text-brand-muted">
                Didn&apos;t receive the email? Check your spam folder or{" "}
                <button
                  onClick={() => setEmailSent(false)}
                  className="font-semibold text-brand-ink underline underline-offset-4"
                >
                  try again
                </button>
                .
              </p>
              <div className="pt-2">
                <Button variant="outline" className="w-full" asChild>
                    <Link href="/auth">
                    <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                    back to sign in
                    </Link>
                  </Button>
              </div>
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
        {notice && !isRevoked && !isAlreadyRevoked && (
          <div className="px-6 pt-6">
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          </div>
        )}
        {(isRevoked || isAlreadyRevoked) && (
          <div className="px-6 pt-6">
            <Alert variant="destructive">
              <ShieldAlert className="h-4 w-4" />
              <AlertDescription>
                {isRevoked
                  ? "you're signed out everywhere, and your old password no longer works. we've emailed you a link to pick a new one. no email? enter your address below."
                  : "this was already done: you were signed out everywhere. to pick a new password, enter your email below."}
              </AlertDescription>
            </Alert>
          </div>
        )}
        <CardHeader>
          <CardTitle>{isRevoked ? "Reset Your Password" : "Forgot Password"}</CardTitle>
          <CardDescription>
            {isRevoked
              ? "Enter your email to receive a new password reset link."
              : "Enter your email address and we'll send you a link to reset your password."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-4 h-4 w-4 text-brand-muted" aria-hidden="true" />
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  className="pl-9"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending reset link...
                </>
              ) : (
                "Send Reset Link"
              )}
            </Button>
          </form>
          <div className="mt-4">
            <Button variant="ghost" className="w-full" asChild>
                <Link href="/auth">
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                back to sign in
                </Link>
              </Button>
          </div>
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
