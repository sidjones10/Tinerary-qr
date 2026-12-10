"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import {
  BUSINESS_SOON_NOTE,
  NOTIFY_ERROR,
  NOTIFY_HINT,
  NOTIFY_LABEL,
  NOTIFY_OFF,
  NOTIFY_SAVED,
  wantsBusinessNotice,
  withBusinessNotice,
} from "@/lib/business-notify"

/** The whole business tab until paid plans exist: one note and one opt-in. */
export function BusinessComingSoon() {
  const { user } = useAuth()
  const [prefs, setPrefs] = useState<unknown>(null)
  const [on, setOn] = useState(false)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")

  useEffect(() => {
    if (!user) return
    let cancelled = false
    createClient()
      .from("user_preferences")
      .select("business_preferences")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setPrefs(data?.business_preferences ?? null)
        setOn(wantsBusinessNotice(data?.business_preferences))
        setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [user])

  const change = async (next: boolean) => {
    if (!user || saving) return
    setSaving(true)
    setOn(next)
    setMessage("")
    const nextPrefs = withBusinessNotice(prefs, next)
    const { error } = await createClient()
      .from("user_preferences")
      .upsert(
        { user_id: user.id, business_preferences: nextPrefs, updated_at: new Date().toISOString() },
        { onConflict: "user_id" },
      )
    setSaving(false)
    if (error) {
      setOn(!next)
      setMessage(NOTIFY_ERROR)
      return
    }
    setPrefs(nextPrefs)
    setMessage(next ? NOTIFY_SAVED : NOTIFY_OFF)
  }

  return (
    <section className="brand-card p-5 sm:p-6" aria-labelledby="business-soon">
      <h2 id="business-soon" className="brand-heading font-display text-xl text-brand-ink">
        business
      </h2>
      <p className="mt-2 text-sm text-brand-muted">{BUSINESS_SOON_NOTE}</p>

      <label className="mt-5 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-brand-line p-3">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]"
          checked={on}
          disabled={!ready || saving}
          onChange={(e) => change(e.target.checked)}
        />
        <span>
          <span className="block text-sm font-medium text-brand-ink">{NOTIFY_LABEL}</span>
          <span className="block text-xs text-brand-muted">{NOTIFY_HINT}</span>
        </span>
      </label>

      <p className="mt-2 min-h-5 text-xs text-brand-muted" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  )
}
