"use client"

import { useEffect, useRef, useState } from "react"
import { birthDateTyping, MIN_AGE, parseBirthDate } from "@/lib/age"
import Link from "next/link"
import { checkEmailText, cleanEmail, postEmailStep, type SendLinkAnswer, type SendLinkError } from "@/lib/send-link"
import { addWaiting } from "@/lib/pending-confirm"
import { EmailStepError, SharedDeviceSwitch } from "@/components/email-step-parts"
import { continueAction } from "@/lib/save-steal"
import { Spinner } from "@/components/start/start-chrome"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const BUTTON = `flex h-14 w-full items-center justify-center gap-2.5 rounded-full font-display text-lg font-bold text-brand-ink ${FOCUS}`

const COPY = {
  save: { heading: "keep it on your list", button: "save it" },
  steal: { heading: "keep your copy", button: "steal it" },
}

/** Sid's words (story 94, 24 Dec). They don't say which answer is the right one. */
const ASK = `your email, and your date of birth. tinerary is ${MIN_AGE} and over.`

interface Props {
  /** The save or steal page that asked: where this person comes back to. */
  next: string
  /** The plan, for "back to the plan". */
  backHref: string
}

/**
 * Story 94: what "save" and "steal" ask a signed-out person for: an email
 * address and a date of birth. No password, no name, nothing to tick.
 */
export function EmailStep({ next, backHref }: Props) {
  const copy = COPY[continueAction(next)]
  const [email, setEmail] = useState("")
  const [birthDate, setBirthDate] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SendLinkError | null>(null)
  const [mailedTo, setMailedTo] = useState("")
  const [title, setTitle] = useState("")
  const [shared, setShared] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
  }, [])

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (busy) return
    const address = cleanEmail(email)
    if (!address) return setError("email")
    if (!parseBirthDate(birthDate)) return setError("birth")
    setBusy(true)
    setError(null)
    const answer = await postEmailStep<SendLinkAnswer>("/api/auth/continue", { email: address, birthDate, next, ...(shared ? { shared: true } : {}) })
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
      <p className="text-[15px] leading-[22px] text-brand-muted">{ASK}</p>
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
        <label htmlFor="email-step-birth" className="text-[13px] font-bold leading-[18px]">
          date of birth
        </label>
        <input
          id="email-step-birth"
          type="text"
          inputMode="numeric"
          autoComplete="bday"
          placeholder="mm/dd/yyyy"
          value={birthDate}
          onChange={(e) => {
            setBirthDate(birthDateTyping(e.target.value, birthDate))
            if (error === "birth" || error === "age") setError(null)
          }}
          aria-invalid={error === "birth"}
          aria-describedby={error ? "email-step-error" : undefined}
          className="brand-field"
        />
        {error && <EmailStepError id="email-step-error" error={error} busy={busy} onRetry={() => submit()} />}
        <SharedDeviceSwitch shared={shared} onChange={setShared} />
        <button type="submit" disabled={busy} className={`bg-brand border-0 ${BUTTON} disabled:opacity-60`}>
          {busy ? <Spinner /> : null}
          {copy.button}
        </button>
      </form>
      <p className="text-[13px] leading-[18px] text-brand-muted">
        by continuing you agree to the{" "}
        <Link href="/terms" target="_blank" className="font-semibold text-brand-ink underline">
          terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" target="_blank" className="font-semibold text-brand-ink underline">
          privacy policy
        </Link>
        .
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
