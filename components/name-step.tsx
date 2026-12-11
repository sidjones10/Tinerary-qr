"use client"

import { useState } from "react"
import { NAME_STEP } from "@/lib/display-name"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

/**
 * Story 70: one required field and one button. There is no "skip": until a
 * name is saved, the person's plans say "someone", and in the start flow the
 * link is not shown.
 */
export function NameStep({ onSave, id = "own-name" }: { onSave: (name: string) => Promise<boolean>; id?: string }) {
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        // Kept exactly as typed; only spaces around it are dropped.
        const value = name.trim()
        if (!value) return setError(NAME_STEP.empty)
        setBusy(true)
        setError("")
        const saved = await onSave(value)
        setBusy(false)
        if (!saved) setError(NAME_STEP.failed)
      }}
      className="flex w-full flex-col gap-3"
      noValidate
    >
      <label id={`${id}-label`} htmlFor={id} className="font-display text-[28px] font-bold leading-8 tracking-[-0.01em] text-brand-ink">
        {NAME_STEP.question}
      </label>
      <input
        id={id}
        type="text"
        autoComplete="given-name"
        autoCapitalize="words"
        enterKeyHint="done"
        // The keyboard opens with the step.
        autoFocus
        required
        maxLength={60}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          if (error) setError("")
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="brand-field normal-case"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[14px] font-semibold leading-5 text-brand-ink">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className={`bg-brand flex h-14 w-full items-center justify-center rounded-full border-0 font-display text-lg font-bold text-brand-ink disabled:opacity-60 ${FOCUS}`}
      >
        {NAME_STEP.save}
      </button>
    </form>
  )
}
