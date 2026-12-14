"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/providers/auth-provider"
import { PASSWORD_OFFER_TITLE } from "@/lib/password-offer"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
/** Only where someone lands after signing in, never over a plan being made or read. */
const HERE = ["/", "/dashboard"]
const MIN = 8

/**
 * Story 102: after the second sign-in by emailed link, offer once to set a
 * password. "not now" closes it for good. Never required.
 */
export function PasswordOffer() {
  const path = usePathname() || "/"
  const { user } = useAuth()
  const here = HERE.includes(path)
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!here || !user || user.user_metadata?.signup !== "send-link") return
    let cancelled = false
    fetch("/api/auth/password-offer")
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => !cancelled && body?.offer === true && setOpen(true))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [here, user])

  if (!open || !here || !user) return null

  const answered = (set: boolean) =>
    fetch("/api/auth/password-offer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ set }) }).catch(() => null)

  const notNow = () => {
    setOpen(false)
    void answered(false)
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (password.length < MIN) return setError(`use at least ${MIN} characters.`)
    setBusy(true)
    setError("")
    const { error: failed } = await createClient().auth.updateUser({ password })
    setBusy(false)
    if (failed) return setError("that password didn’t save. try a different one, or tap not now.")
    await answered(true)
    setDone(true)
  }

  return (
    <div className="fixed inset-0 z-[900] flex items-end justify-center bg-black/40 md:items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-offer-title"
        className="brand-page flex max-h-[100dvh] w-full max-w-[480px] flex-col gap-3 overflow-y-auto rounded-t-[28px] border-2 border-brand-ink px-5 pb-8 pt-6 lowercase md:rounded-[28px] md:p-8"
      >
        <h2 id="password-offer-title" className="font-display text-2xl font-bold leading-7">
          {PASSWORD_OFFER_TITLE}
        </h2>
        {done ? (
          <>
            <p role="status" className="text-[15px] leading-[22px]">
              password set. next time, sign in with your email and this password. the emailed link still works too.
            </p>
            <button type="button" onClick={() => setOpen(false)} className={`bg-brand h-14 w-full rounded-full border-0 font-display text-lg font-bold text-brand-ink ${FOCUS}`}>
              done
            </button>
          </>
        ) : (
          <form onSubmit={save} noValidate className="flex flex-col gap-3">
            <p className="text-[15px] leading-[22px] text-brand-muted">you don’t have to. the emailed link keeps working either way.</p>
            <label htmlFor="password-offer-field" className="text-[13px] font-bold leading-[18px]">
              password
            </label>
            <input
              id="password-offer-field"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={error ? "password-offer-error" : "password-offer-hint"}
              aria-invalid={Boolean(error)}
              className="brand-field normal-case"
            />
            <p id="password-offer-hint" className="text-[13px] leading-[18px] text-brand-muted">
              at least {MIN} characters.
            </p>
            {error && (
              <p id="password-offer-error" role="alert" className="text-[13px] font-semibold leading-[18px]">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={`bg-brand h-14 w-full rounded-full border-0 font-display text-lg font-bold text-brand-ink disabled:opacity-60 ${FOCUS}`}>
              set password
            </button>
            <button type="button" onClick={notNow} className={`h-14 w-full rounded-full border-2 border-brand-ink bg-white font-display text-lg font-bold text-brand-ink ${FOCUS}`}>
              not now
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
