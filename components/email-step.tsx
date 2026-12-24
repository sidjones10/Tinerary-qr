"use client"

import { useEffect, useRef, useState } from "react"
import { MIN_AGE } from "@/lib/age"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { checkEmailText, cleanEmail, postEmailStep, type SendLinkAnswer, type SendLinkError } from "@/lib/send-link"
import { addWaiting } from "@/lib/pending-confirm"
import { EmailStepError, SharedDeviceSwitch } from "@/components/email-step-parts"
import { continueAction } from "@/lib/save-steal"
import { Spinner } from "@/components/start/start-chrome"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const BUTTON = `flex h-14 w-full items-center justify-center gap-2.5 rounded-full font-display text-lg font-bold text-brand-ink ${FOCUS}`

const COPY = {
  save: {
    heading: "save it to your list",
    intro: "your email keeps your saved plans in one place. no password needed.",
    button: "save it",
  },
  steal: {
    heading: "steal it",
    intro: "your email keeps your copy yours, so you can change it later. no password needed.",
    button: "steal it",
  },
}

interface Props {
  /** The save or steal page that asked: where this person comes back to. */
  next: string
  /** The plan, for "back to the plan". */
  backHref: string
}

/**
 * Story 94: what "save" and "steal" ask a signed-out person for. An email
 * address, or one tap on Apple or Google where those are switched on.
 * Nothing else: no password, no age field, nothing to tick.
 */
export function EmailStep({ next, backHref }: Props) {
  const copy = COPY[continueAction(next)]
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SendLinkError | null>(null)
  const [mailedTo, setMailedTo] = useState("")
  const [title, setTitle] = useState("")
  const [shared, setShared] = useState(false)
  const [providers, setProviders] = useState({ apple: false, google: false })
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
    fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : null))
      .then((found) => found && setProviders({ apple: found.apple === true, google: found.google === true }))
      .catch(() => {})
  }, [])

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (busy) return
    const address = cleanEmail(email)
    if (!address) return setError("email")
    setBusy(true)
    setError(null)
    const answer = await postEmailStep<SendLinkAnswer>("/api/auth/continue", { email: address, next, ...(shared ? { shared: true } : {}) })
    if (answer.status === "signed-in") {
      // Signed in on this browser now: load the page afresh and it does the rest.
      window.location.assign(next)
      return
    }
    if (answer.status === "check-email") {
      // Story 102: kept on this device for 7 days; home says so until the link is tapped.
      const action = continueAction(next)
      addWaiting({ key: next, kind: action, title: answer.title || "", email: address, path: next })
      setTitle(answer.title || "")
      setMailedTo(address)
    } else setError(answer.reason)
    setBusy(false)
  }

  const continueWith = async (provider: "apple" | "google") => {
    setBusy(true)
    setError(null)
    const { error: failed } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    })
    if (failed) {
      setError("other")
      setBusy(false)
    }
  }

  if (mailedTo) {
    return (
      <section aria-labelledby="email-step-title" className="flex w-full flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-brand-tint p-5 text-left">
        <h1 id="email-step-title" className="font-display text-2xl font-bold leading-7">
          check your email
        </h1>
        <p role="status" className="text-[15px] leading-[22px]">
          <span className="normal-case">{checkEmailText(title, continueAction(next))}</span>
        </p>
        <p className="text-[13px] leading-[18px] text-brand-muted">
          we sent it to <strong className="[overflow-wrap:anywhere] normal-case">{mailedTo}</strong>. nothing is saved until you tap it.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" onClick={() => setMailedTo("")} className={`border-0 bg-transparent p-0 font-bold text-brand-ink underline ${FOCUS}`}>
            use a different email
          </button>
          <Link href={backHref} className={`font-bold text-brand-ink underline ${FOCUS}`}>
            back to the plan
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="email-step-title" className="flex w-full flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-brand-tint p-5 text-left">
      <h1 id="email-step-title" className="font-display text-2xl font-bold leading-7">
        {copy.heading}
      </h1>
      <p className="text-[15px] leading-[22px] text-brand-muted">{copy.intro}</p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <label htmlFor="email-step-email" className="text-[13px] font-bold leading-[18px]">
          email
        </label>
        <input
          ref={field}
          id="email-step-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (error === "email") setError(null)
          }}
          aria-invalid={error === "email"}
          aria-describedby={error ? "email-step-error" : undefined}
          className="brand-field normal-case"
        />
        {error && <EmailStepError id="email-step-error" error={error} busy={busy} onRetry={() => submit()} />}
        <SharedDeviceSwitch shared={shared} onChange={setShared} />
        <button type="submit" disabled={busy} className={`bg-brand border-0 ${BUTTON} disabled:opacity-60`}>
          {busy ? <Spinner /> : null}
          {copy.button}
        </button>
      </form>
      {(providers.apple || providers.google) && (
        <div className="flex flex-col gap-2.5">
          <span className="text-center text-[13px] leading-[18px] text-brand-muted">or</span>
          {providers.apple && (
            <button type="button" disabled={busy} onClick={() => continueWith("apple")} className={`border-2 border-brand-ink bg-white ${BUTTON}`}>
              continue with <span className="normal-case">Apple</span>
            </button>
          )}
          {providers.google && (
            <button type="button" disabled={busy} onClick={() => continueWith("google")} className={`border-2 border-brand-ink bg-white ${BUTTON}`}>
              continue with <span className="normal-case">Google</span>
            </button>
          )}
        </div>
      )}
      <p className="text-[13px] leading-[18px] text-brand-muted">
        by continuing you agree to the{" "}
        <Link href="/terms" target="_blank" className="font-semibold text-brand-ink underline">
          terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" target="_blank" className="font-semibold text-brand-ink underline">
          privacy policy
        </Link>
        , and confirm you’re {MIN_AGE} or older.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href={`/auth?redirectTo=${encodeURIComponent(next)}`} className={`font-bold text-brand-ink underline ${FOCUS}`}>
          sign in with a password
        </Link>
        <Link href={backHref} className={`font-bold text-brand-ink underline ${FOCUS}`}>
          back to the plan
        </Link>
      </div>
    </section>
  )
}
