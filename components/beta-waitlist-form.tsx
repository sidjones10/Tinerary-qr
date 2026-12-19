"use client"

import Link from "next/link"
import { useId, useState } from "react"
import { CheckCircle2, Loader2 } from "lucide-react"
import { EMAIL_REGEX } from "@/lib/beta-waitlist"

type Status = "idle" | "submitting" | "done" | "error"

const inputClass =
  "w-full min-h-[44px] rounded-full border-2 border-brand-ink bg-white px-5 py-3 text-base text-brand-ink placeholder:text-brand-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-pink disabled:opacity-60"

/**
 * The beta waitlist form: email, plus an optional instagram handle and city.
 * Sits on the brand gradient. Posts to /api/beta-waitlist.
 */
export function BetaWaitlistForm({ source }: { source: string }) {
  const [email, setEmail] = useState("")
  const [instagram, setInstagram] = useState("")
  const [city, setCity] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState("")
  const emailId = useId()
  const igId = useId()
  const cityId = useId()
  const errorId = useId()
  const privacyId = useId()

  function fail(message: string) {
    setStatus("error")
    setError(message)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (status === "submitting") return

    const value = email.trim()
    if (!value) return fail("enter your email.")
    if (!EMAIL_REGEX.test(value))
      return fail("that doesn't look like an email. check it and try again.")

    setStatus("submitting")
    setError("")
    try {
      const res = await fetch("/api/beta-waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value, instagram, city, source }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        return fail(
          (data?.error ?? "something went wrong on our end. try again in a minute.").toLowerCase(),
        )
      }
      setStatus("done")
    } catch {
      fail("we couldn't reach the server. check your connection and try again.")
    }
  }

  if (status === "done") {
    return (
      <div
        role="status"
        className="mx-auto flex w-full max-w-md items-start gap-3 text-left lowercase"
      >
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-lg font-semibold">you&apos;re on the list.</p>
          <p className="mt-1">
            we&apos;re letting people in a few at a time. when it&apos;s your turn, the invite comes
            to your email.
          </p>
        </div>
      </div>
    )
  }

  const submitting = status === "submitting"
  const hasError = status === "error"
  const clearError = () => {
    if (hasError) {
      setStatus("idle")
      setError("")
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mx-auto w-full max-w-md space-y-4 text-left lowercase"
    >
      <div>
        <label htmlFor={emailId} className="mb-1 block font-semibold">
          email
        </label>
        <input
          id={emailId}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            clearError()
          }}
          placeholder="you@example.com"
          aria-invalid={hasError}
          aria-describedby={[privacyId, hasError ? errorId : ""].filter(Boolean).join(" ")}
          disabled={submitting}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor={igId} className="mb-1 block font-semibold">
          instagram <span className="font-normal">(optional)</span>
        </label>
        <input
          id={igId}
          type="text"
          name="instagram"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={60}
          value={instagram}
          onChange={(e) => {
            setInstagram(e.target.value)
            clearError()
          }}
          placeholder="@yourhandle"
          disabled={submitting}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor={cityId} className="mb-1 block font-semibold">
          city <span className="font-normal">(optional)</span>
        </label>
        <input
          id={cityId}
          type="text"
          name="city"
          autoComplete="address-level2"
          maxLength={80}
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="san antonio"
          disabled={submitting}
          className={inputClass}
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
        className="btn-on-brand w-full"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {submitting ? "saving…" : "get on the list"}
      </button>

      <p
        id={errorId}
        role="alert"
        className={
          hasError ? "inline-block rounded-full bg-white px-3 py-1 text-sm text-primary" : "sr-only"
        }
      >
        {hasError ? error : ""}
      </p>

      <p id={privacyId} className="text-sm">
        we only use this to invite you to the beta and tell you when it&apos;s your turn. no
        newsletter, no selling it, no sharing it. want off the list? email{" "}
        <a
          href="mailto:support@tinerary.com"
          className="font-semibold underline underline-offset-4"
        >
          support@tinerary.com
        </a>{" "}
        and we&apos;ll delete it. the{" "}
        <Link href="/privacy" className="font-semibold underline underline-offset-4">
          privacy policy
        </Link>{" "}
        has the rest.
      </p>
    </form>
  )
}
