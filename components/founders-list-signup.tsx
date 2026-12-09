"use client"

import { useId, useState } from "react"
import { CheckCircle2, Loader2 } from "lucide-react"
import { TINERARY_YELLOW } from "@/lib/brand"

interface Props {
  source?: string
  className?: string
  placeholder?: string
  /** "dark" sits on a dark surface (light text); "light" sits on a plain light surface. */
  tone?: "dark" | "light"
  buttonLabel?: string
}

type Status = "idle" | "submitting" | "joined" | "already" | "error"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function FoundersListSignup({
  source = "homepage",
  className = "",
  placeholder = "Leave your email if you travel like this.",
  tone = "dark",
  buttonLabel = "Join the Founders' List",
}: Props) {
  const [email, setEmail] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState("")
  const errorId = useId()
  const dark = tone === "dark"

  function fail(message: string) {
    setStatus("error")
    setError(message)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (status === "submitting") return

    const value = email.trim()
    if (!value) return fail("Enter your email address.")
    if (!EMAIL_REGEX.test(value)) {
      return fail("That doesn't look like an email address. Check it and try again.")
    }

    setStatus("submitting")
    setError("")
    try {
      const res = await fetch("/api/founders-list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: value,
          source,
          referrer: typeof document !== "undefined" ? document.referrer : "",
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        return fail(data?.error ?? "Something went wrong on our end. Please try again in a minute.")
      }
      setStatus(data.status === "already" ? "already" : "joined")
      setEmail("")
    } catch {
      fail("We couldn't reach the server. Check your connection and try again.")
    }
  }

  if (status === "joined" || status === "already") {
    return (
      <div
        role="status"
        className={`w-full max-w-xl mx-auto flex items-start justify-center gap-3 text-left ${className}`}
      >
        <CheckCircle2 className="h-6 w-6 mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-lg font-medium">
            {status === "already" ? "You're already on the list." : "You're on the list."}
          </p>
          <p className="mt-1 text-sm opacity-80">
            {status === "already"
              ? "No need to sign up again. We have your email."
              : "We'll email you when there's news."}
          </p>
        </div>
      </div>
    )
  }

  const submitting = status === "submitting"
  const hasError = status === "error"

  return (
    <form onSubmit={handleSubmit} noValidate className={`w-full max-w-xl mx-auto ${className}`}>
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (hasError) {
              setStatus("idle")
              setError("")
            }
          }}
          placeholder={placeholder}
          aria-label="Email address"
          aria-invalid={hasError}
          aria-describedby={hasError ? errorId : undefined}
          disabled={submitting}
          className={`flex-1 min-h-[44px] px-4 py-3 bg-transparent border text-base focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${
            dark
              ? "text-[#f5f5f0] placeholder:text-[#f5f5f0]/50 focus-visible:ring-[#f5f5f0]"
              : "text-neutral-900 placeholder:text-neutral-500 focus-visible:ring-neutral-900"
          }`}
          style={{
            borderColor: hasError ? "#f87171" : dark ? "rgba(245,245,240,0.4)" : "rgba(23,23,23,0.35)",
          }}
        />
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className="min-h-[44px] px-6 py-3 inline-flex items-center justify-center gap-2 font-semibold tracking-wide uppercase text-sm hover:opacity-90 disabled:opacity-70"
          style={{ backgroundColor: TINERARY_YELLOW, color: "#0a0a0a" }}
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {submitting ? "Joining…" : buttonLabel}
        </button>
      </div>
      <p
        id={errorId}
        role="alert"
        className={`mt-3 text-sm text-left ${hasError ? "" : "sr-only"} ${dark ? "text-red-300" : "text-red-700"}`}
      >
        {hasError ? error : ""}
      </p>
    </form>
  )
}
