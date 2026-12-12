"use client"

import { useId, useState } from "react"
import { CheckCircle2, Loader2 } from "lucide-react"

interface Props {
  source?: string
  className?: string
  placeholder?: string
  /** "brand" sits on the gradient (white text, white button); "light" sits on a plain surface. */
  tone?: "brand" | "light"
  buttonLabel?: string
  /** A visible label above the box (story 98: "get new trips by email"). */
  label?: string
  /** A line under the label, e.g. that the box is optional. */
  hint?: string
  /** Show every word this form says in lowercase, as the homepage does. */
  lowercase?: boolean
  /** An outline button, for when the box is the optional thing under a main button. */
  quiet?: boolean
}

type Status = "idle" | "submitting" | "joined" | "already" | "error"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function FoundersListSignup({
  source = "homepage",
  className = "",
  placeholder = "Leave your email if you travel like this.",
  tone = "light",
  buttonLabel = "Get early access",
  label,
  hint,
  lowercase = false,
  quiet = false,
}: Props) {
  const [email, setEmail] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState("")
  const errorId = useId()
  const inputId = useId()
  const hintId = useId()
  const onBrand = tone === "brand"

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
        className={`w-full max-w-xl mx-auto flex items-start justify-center gap-3 text-left ${lowercase ? "lowercase" : ""} ${className}`}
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
    <form onSubmit={handleSubmit} noValidate className={`w-full max-w-xl mx-auto ${lowercase ? "lowercase" : ""} ${className}`}>
      {label && (
        <label htmlFor={inputId} className="mb-1 block text-left font-semibold">
          {label}
        </label>
      )}
      {hint && (
        <p id={hintId} className="mb-3 text-left text-sm">
          {hint}
        </p>
      )}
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
          id={inputId}
          aria-label={label ? undefined : "Email address"}
          aria-invalid={hasError}
          aria-describedby={[hint ? hintId : "", hasError ? errorId : ""].filter(Boolean).join(" ") || undefined}
          disabled={submitting}
          className={`flex-1 min-h-[44px] rounded-full border-2 bg-white px-5 py-3 text-base text-brand-ink placeholder:text-brand-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60 ${
            onBrand ? "focus-visible:ring-white focus-visible:ring-offset-brand-pink" : "focus-visible:ring-brand-ink"
          } ${hasError ? "border-primary" : "border-brand-ink"}`}
        />
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className={onBrand ? (quiet ? "btn-on-brand-outline" : "btn-on-brand") : "btn-brand"}
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {submitting ? "Joining…" : buttonLabel}
        </button>
      </div>
      <p
        id={errorId}
        role="alert"
        className={`mt-3 text-sm text-left ${hasError ? "" : "sr-only"} ${
          onBrand ? "inline-block rounded-full bg-white px-3 py-1 text-primary" : "text-primary"
        }`}
      >
        {hasError ? error : ""}
      </p>
    </form>
  )
}
