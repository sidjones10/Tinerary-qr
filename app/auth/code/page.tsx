"use client"

import type React from "react"
import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LEGAL_CONTACT } from "@/lib/legal/meta"
import { safeRedirectPath } from "@/lib/steal"
import { createClient } from "@/lib/supabase/client"

type Step =
  | { kind: "loading" }
  | { kind: "code"; factorId: string }
  | { kind: "start" }
  | { kind: "setup"; factorId: string; qrCode: string; secret: string; uri: string }

/** The code step of two-step sign-in, and setting it up the first time. See lib/two-step.ts. */
function CodeStep() {
  const next = safeRedirectPath(useSearchParams()?.get("next")) ?? "/dashboard"
  const [step, setStep] = useState<Step>({ kind: "loading" })
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void (async () => {
      const { data, error: failed } = await createClient().auth.mfa.listFactors()
      if (failed) {
        window.location.replace(`/auth?redirectTo=${encodeURIComponent(next)}`)
        return
      }
      const factor = data.totp[0]
      setStep(factor ? { kind: "code", factorId: factor.id } : { kind: "start" })
    })()
  }, [next])

  async function post(path: string, body?: unknown) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) })
      const result = await res.json()
      if (result.success) return result
      setError(result.message || "that didn't work. try again.")
    } catch {
      setError("we couldn't reach the server. try again.")
    } finally {
      setBusy(false)
    }
    return null
  }

  async function startSetup() {
    const result = await post("/api/auth/mfa/enroll")
    if (result) setStep({ kind: "setup", factorId: result.factorId, qrCode: result.qrCode, secret: result.secret, uri: result.uri })
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault()
    if ((step.kind !== "code" && step.kind !== "setup") || code.length !== 6) return
    const result = await post("/api/auth/mfa/verify", { factorId: step.factorId, code })
    // A full load, so every part of the page picks up the new session.
    if (result) window.location.assign(next)
    else setCode("")
  }

  async function useAnotherAccount() {
    await createClient().auth.signOut({ scope: "local" })
    window.location.assign("/auth")
  }

  if (step.kind === "loading") {
    return (
      <div role="status" aria-label="loading" className="flex justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <Card className="brand-card w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-center text-xl">
          <h1>{step.kind === "code" ? "enter your code" : "set up two-step sign-in"}</h1>
        </CardTitle>
        <CardDescription className="text-center">
          {step.kind === "code"
            ? "open your authenticator app and type the six digits it shows for tinerary."
            : "this page needs a code from an authenticator app as well as your sign-in. it takes about two minutes."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {step.kind === "start" && (
          <>
            <p className="text-sm">you&apos;ll need an authenticator app, such as google authenticator, 1password or authy.</p>
            <Button className="w-full" onClick={startSetup} disabled={busy}>
              {busy ? "one second..." : "start setup"}
            </Button>
          </>
        )}

        {step.kind === "setup" && (
          <div className="space-y-3 text-sm">
            <p>1. scan this with your authenticator app.</p>
            {/* A data address made by Supabase, not a file. */}
            <img src={step.qrCode} alt="QR code for your authenticator app" className="mx-auto h-48 w-48 bg-white" />
            <p>
              on your phone already?{" "}
              <a href={step.uri} className="font-bold text-brand-ink underline">
                open your authenticator app
              </a>{" "}
              or copy this key into it:
            </p>
            <code className="block select-all break-all rounded bg-muted p-2 text-center font-mono text-xs normal-case">{step.secret}</code>
            <p>2. save that key in your password manager too. if you lose your phone, it&apos;s how you get back in.</p>
            <p>3. type the six digits the app shows.</p>
          </div>
        )}

        {step.kind !== "start" && (
          <form onSubmit={sendCode} className="space-y-3">
            <Label htmlFor="code">six-digit code</Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus={step.kind === "code"}
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="text-center font-mono text-lg tracking-widest"
            />
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
              {busy ? "checking..." : "continue"}
            </Button>
          </form>
        )}

        {step.kind === "code" && (
          <p className="text-center text-xs text-muted-foreground">
            lost your authenticator app? email{" "}
            <a href={`mailto:${LEGAL_CONTACT}`} className="underline">
              {LEGAL_CONTACT}
            </a>
          </p>
        )}
        <button type="button" onClick={useAnotherAccount} className="min-h-[44px] w-full text-sm underline">
          use another account
        </button>
      </CardContent>
    </Card>
  )
}

export default function CodePage() {
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
      <AppHeader />
      <main className="flex flex-1 items-center justify-center p-4">
        <Suspense fallback={null}>
          <CodeStep />
        </Suspense>
      </main>
    </div>
  )
}
