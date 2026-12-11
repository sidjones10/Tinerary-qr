"use client"

import { usePathname } from "next/navigation"
import { NameStep } from "@/components/name-step"
import { useOwnName } from "@/hooks/use-own-name"

/** Pages that ask on their own (the start flow) or must stay readable first. */
const NOT_HERE = ["/start", "/auth", "/privacy", "/terms"]

/**
 * Story 70: someone signed in without a name of their own (none, or one that
 * was made from their email address) is asked for one before anything else.
 * Until they answer, friends see "someone".
 */
export function NameGate() {
  const path = usePathname() || "/"
  const here = !NOT_HERE.some((p) => path === p || path.startsWith(`${p}/`))
  const { status, save } = useOwnName(here)
  if (!here || status !== "needed") return null
  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/40 md:items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gate-name-label"
        className="brand-page flex max-h-[100dvh] w-full max-w-[480px] flex-col gap-3 overflow-y-auto rounded-t-[28px] border-2 border-brand-ink px-5 pb-8 pt-6 md:rounded-[28px] md:p-8"
      >
        <NameStep id="gate-name" onSave={save} />
      </div>
    </div>
  )
}
