"use client"

import { useState } from "react"
import Link from "next/link"
import { planHref } from "@/lib/start-flow"
import { SCRATCH_CHOICES } from "@/lib/starters"

const LINK =
  "flex min-h-[44px] items-center justify-center px-3 text-[15px] font-semibold text-brand-ink underline underline-offset-[3px] md:text-base"

/**
 * "start from scratch" on step 1, where no type has been chosen yet: it asks
 * which one before opening the blank editor, instead of assuming.
 */
export function ScratchLink() {
  const [asking, setAsking] = useState(false)

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} aria-expanded={false} className={`${LINK} self-center border-0 bg-transparent`}>
        start from scratch
      </button>
    )
  }

  return (
    <div role="group" aria-label="start from scratch" className="flex flex-col items-center gap-2.5 self-center">
      <p className="text-[15px] font-semibold leading-[22px] md:text-base" aria-live="polite">
        start from scratch. what is it?
      </p>
      <div className="flex flex-wrap justify-center gap-2.5">
        {SCRATCH_CHOICES.map((choice, index) => (
          <Link key={choice.kind} href={planHref(choice.kind)} autoFocus={index === 0} className="btn-brand-outline min-w-[120px] no-underline">
            {choice.label}
          </Link>
        ))}
      </div>
    </div>
  )
}
