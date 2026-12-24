"use client"

import { useState } from "react"
import { cleanEmail, failureFrom, sendLinkErrorText } from "@/lib/send-link"
import { SharedDeviceSwitch } from "@/components/email-step-parts"

/** On the sign-in page: get a link by email, for an account with no password (or a forgotten one). */
export function SignInLinkForm({ next }: { next?: string | null }) {
  const [email, setEmail] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle")
  const [error, setError] = useState("")
  const [shared, setShared] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const address = cleanEmail(email)
    if (!address) return setError(sendLinkErrorText("email"))
    setState("busy")
    setError("")
    try {
      const res = await fetch("/api/auth/sign-in-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: address, next: next || undefined, ...(shared ? { shared: true } : {}) }),
      })
      if (res.ok) return setState("sent")
      const answer = await res.json().catch(() => null)
      setError(sendLinkErrorText(failureFrom({ online: true, status: res.status, reason: answer?.reason })).replace(" your plan is saved on this device.", ""))
    } catch {
      setError(sendLinkErrorText(failureFrom({ online: navigator.onLine !== false, thrown: true })).replace(" your plan is saved on this device.", ""))
    }
    setState("idle")
  }

  if (state === "sent") {
    return (
      <p role="status" className="mb-4 rounded-md bg-brand-tint p-3 text-sm text-brand-ink">
        if that address has an account, a sign-in link is on its way. open it on any device.
      </p>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="mb-4 flex flex-col gap-2 rounded-md bg-brand-tint p-3">
      <label htmlFor="sign-in-link-email" className="text-sm font-semibold text-brand-ink">
        no password? get a sign-in link by email
      </label>
      <div className="flex gap-2">
        <input
          id="sign-in-link-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="brand-field min-w-0 flex-1 normal-case"
        />
        <button type="submit" disabled={state === "busy"} className="bg-brand h-11 flex-none rounded-full border-0 px-4 text-sm font-bold text-brand-ink disabled:opacity-60">
          email me a link
        </button>
      </div>
      <SharedDeviceSwitch shared={shared} onChange={setShared} />
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-brand-ink">
          {error}
        </p>
      )}
    </form>
  )
}
