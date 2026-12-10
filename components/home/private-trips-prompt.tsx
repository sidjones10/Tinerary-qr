"use client"

import { useEffect, useState } from "react"
import {
  answerPrivateTripsPrompt,
  fetchPrivateTripsPrompt,
  PRIVATE_TRIPS_FAILED,
  PRIVATE_TRIPS_WARNING,
  PRIVATE_TRIPS_WHY,
  privateTripsAnswers,
  privateTripsQuestion,
  type PrivateTripsPrompt as Prompt,
} from "@/lib/private-trips-prompt"

const BUTTON =
  "flex min-h-[48px] flex-1 items-center justify-center rounded-full border-2 border-brand-ink px-5 font-display text-base font-bold text-brand-ink disabled:opacity-50 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

/**
 * Asked once, at the top of home, of the few people whose trips were made
 * private when profile privacy was retired. Shows nothing for everyone else.
 */
export function PrivateTripsPrompt({ userId }: { userId: string }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let cancelled = false
    fetchPrivateTripsPrompt(userId)
      .then((found) => !cancelled && setPrompt(found))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!prompt) return null

  const answer = async (makePublic: boolean) => {
    setSaving(true)
    setError("")
    try {
      await answerPrivateTripsPrompt(makePublic)
      setPrompt(null)
    } catch {
      setError(PRIVATE_TRIPS_FAILED)
    }
    setSaving(false)
  }

  return (
    <section aria-labelledby="private-trips-question" className="brand-card mx-auto mb-7 flex max-w-[1040px] flex-col gap-3 p-5">
      <h2 id="private-trips-question" className="font-display text-[22px] font-bold leading-7">
        {privateTripsQuestion(prompt)}
      </h2>
      <p className="text-sm leading-5 text-brand-muted">{PRIVATE_TRIPS_WHY}</p>
      <p className="text-sm leading-5 text-brand-muted">{PRIVATE_TRIPS_WARNING}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" disabled={saving} onClick={() => void answer(true)} className={`${BUTTON} bg-brand`}>
          {privateTripsAnswers(prompt).yes}
        </button>
        <button type="button" disabled={saving} onClick={() => void answer(false)} className={`${BUTTON} bg-white hover:bg-brand-tint`}>
          {privateTripsAnswers(prompt).no}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold leading-5">
          {error}
        </p>
      )}
    </section>
  )
}
