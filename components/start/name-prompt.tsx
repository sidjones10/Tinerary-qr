"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

/**
 * Asked once, after the link is on the screen, of someone whose account was
 * made from an email address alone: what friends should see as their name.
 * Saved exactly as typed. Answering or skipping both close the question for good.
 */
export function NamePrompt() {
  // Read from the session, not the auth provider: this card is also shown on its own.
  const [user, setUser] = useState<{ id: string } | null>(null)
  const [show, setShow] = useState(false)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [thanks, setThanks] = useState("")

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    supabase.auth
      .getSession()
      .then(async ({ data }: { data: { session: { user: { id: string; user_metadata?: Record<string, unknown> } } | null } }) => {
        const who = data.session?.user
        if (!who || who.user_metadata?.name_asked) return
        const { data: profile } = await supabase.from("my_profile").select("name").eq("id", who.id).maybeSingle()
        if (cancelled || !profile || (profile.name || "").trim()) return
        setUser({ id: who.id })
        setShow(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (thanks) {
    return (
      <p role="status" className="rounded-[22px] border-2 border-brand-ink bg-brand-tint px-5 py-4 text-[15px] font-semibold leading-[22px]">
        {thanks}
      </p>
    )
  }
  if (!show || !user) return null

  const close = async (value: string | null) => {
    if (busy) return
    setBusy(true)
    setError("")
    const supabase = createClient()
    if (value) {
      const { error: failed } = await supabase.from("profiles").update({ name: value }).eq("id", user.id)
      if (failed) {
        setError("that didn’t save. try again.")
        setBusy(false)
        return
      }
    }
    // Remembered on the account, so the question is not asked again on another device.
    await supabase.auth.updateUser({ data: { name_asked: true, ...(value ? { name: value } : {}) } }).catch(() => null)
    setBusy(false)
    setShow(false)
    if (value) setThanks(`saved. your friends will see ${value}.`)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const value = name.trim()
        if (!value) return setError("type a name, or skip this.")
        close(value)
      }}
      className="flex flex-col gap-3 rounded-[22px] border-2 border-brand-ink bg-brand-tint px-5 py-4"
    >
      <label htmlFor="friend-name" className="font-display text-lg font-bold leading-6">
        what should your friends see as your name?
      </label>
      <input
        id="friend-name"
        type="text"
        autoComplete="name"
        maxLength={60}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-describedby={error ? "friend-name-error" : undefined}
        className="brand-field normal-case"
      />
      {error && (
        <p id="friend-name-error" role="alert" className="text-[13px] font-semibold leading-[18px]">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={busy} className={`bg-brand h-12 rounded-full border-0 px-6 font-display text-base font-bold text-brand-ink disabled:opacity-60 ${FOCUS}`}>
          save my name
        </button>
        <button type="button" disabled={busy} onClick={() => close(null)} className={`border-0 bg-transparent p-0 text-sm font-bold text-brand-ink underline ${FOCUS}`}>
          skip
        </button>
      </div>
    </form>
  )
}
