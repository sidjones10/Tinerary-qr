"use client"

import { useEffect, useRef, useState } from "react"
import { MIN_AGE } from "@/lib/age"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { arrivalPath, checkEmailText, cleanEmail, postEmailStep, type SendLinkAnswer, type SendLinkError } from "@/lib/send-link"
import { addWaiting } from "@/lib/pending-confirm"
import { EmailStepError, SharedDeviceSwitch } from "@/components/email-step-parts"
import type { PlanDraft } from "@/lib/start-flow"
import { Spinner } from "@/components/start/start-chrome"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const BUTTON = `flex h-14 w-full items-center justify-center gap-2.5 rounded-full font-display text-lg font-bold text-brand-ink ${FOCUS}`

interface Props {
  draft: PlanDraft
  /** Where the editor is, so "sign in with a password" can come back to it. */
  backPath: string
  onClose: () => void
  /** "open" is "just save it" (story 94): the plan opens once made, with no share sheet. */
  then?: "open" | null
}

/**
 * What "add people" asks a signed-out person for: an email address, or
 * one tap on Apple or Google where those are switched on. Nothing else.
 */
export function SendGate({ draft, backPath, onClose, then = null }: Props) {
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SendLinkError | null>(null)
  const [mailedTo, setMailedTo] = useState("")
  const [shared, setShared] = useState(false)
  const [providers, setProviders] = useState({ apple: false, google: false })
  const field = useRef<HTMLInputElement>(null)
  const arrive = arrivalPath(draft.kind, null, then)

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
    const answer = await postEmailStep<SendLinkAnswer>("/api/start/send-link", { email: address, draft, ...(then ? { then } : {}), ...(shared ? { shared: true } : {}) })
    if (answer.status === "signed-in") {
      // The account is there and this browser is signed in to it. Load the
      // editor afresh so it sees that, and it sends the plan on arrival.
      window.location.assign(arrive)
      return
    }
    if (answer.status === "check-email") {
      // Story 102: the plan waits on this device (the editor keeps the draft)
      // for 7 days, and home says so until the link is tapped.
      addWaiting({ key: "draft", kind: "plan", title: draft.title || "", email: address, path: arrive, then })
      setMailedTo(address)
    } else setError(answer.reason)
    setBusy(false)
  }

  const continueWith = async (provider: "apple" | "google") => {
    setBusy(true)
    setError(null)
    const { error: failed } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(arrive)}` },
    })
    if (failed) {
      setError("other")
      setBusy(false)
    }
  }

  if (mailedTo) {
    return (
      <section aria-labelledby="send-gate-title" className="flex flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-brand-tint p-5">
        <h2 id="send-gate-title" className="font-display text-2xl font-bold leading-7">
          check your email
        </h2>
        <p role="status" className="text-[15px] leading-[22px]">
          <span className="normal-case">{checkEmailText(draft.title || "")}</span>
        </p>
        <p className="text-[13px] leading-[18px] text-brand-muted">
          we sent it to <strong className="[overflow-wrap:anywhere] normal-case">{mailedTo}</strong>. your plan is kept on this device for 7 days. you can close this page.
        </p>
        <button type="button" onClick={() => setMailedTo("")} className={`self-start border-0 bg-transparent p-0 text-sm font-bold text-brand-ink underline ${FOCUS}`}>
          use a different email
        </button>
      </section>
    )
  }

  return (
    <section aria-labelledby="send-gate-title" className="flex flex-col gap-3 rounded-3xl border-2 border-brand-ink bg-brand-tint p-5">
      <h2 id="send-gate-title" className="font-display text-2xl font-bold leading-7">
        where should we save it?
      </h2>
      <p className="text-[15px] leading-[22px] text-brand-muted">your email keeps this plan yours, so you can change it later. no password needed.</p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <label htmlFor="send-email" className="text-[13px] font-bold leading-[18px]">
          email
        </label>
        <input
          ref={field}
          id="send-email"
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
          aria-describedby={error ? "send-gate-error" : undefined}
          className="brand-field normal-case"
        />
        {error && <EmailStepError id="send-gate-error" error={error} busy={busy} onRetry={() => submit()} />}
        <SharedDeviceSwitch shared={shared} onChange={setShared} />
        <button type="submit" disabled={busy} className={`bg-brand border-0 ${BUTTON} disabled:opacity-60`}>
          {busy ? <Spinner /> : null}
          {then === "open" ? "save it" : "add people"}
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
        <Link href={`/auth?redirectTo=${encodeURIComponent(backPath)}`} className={`font-bold text-brand-ink underline ${FOCUS}`}>
          sign in with a password
        </Link>
        <button type="button" onClick={onClose} className={`border-0 bg-transparent p-0 font-bold text-brand-ink underline ${FOCUS}`}>
          back to the plan
        </button>
      </div>
    </section>
  )
}
