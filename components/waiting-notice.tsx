"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/providers/auth-provider"
import { forgetWaiting, forgetWaitingFor, listWaiting, waitingText, type Waiting } from "@/lib/pending-confirm"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const HOME = ["/", "/dashboard"]

/**
 * Story 102: home shows "1 plan waiting for you to confirm" until the emailed
 * link is tapped, or 7 days pass. Signing in with that address on this
 * device is the tap: its plans stop waiting.
 */
export function WaitingNotice() {
  const path = usePathname() || "/"
  const { user, isLoading } = useAuth()
  const here = HOME.includes(path)
  const [waiting, setWaiting] = useState<Waiting[]>([])

  useEffect(() => {
    if (!here || isLoading) return
    if (user?.email) forgetWaitingFor(user.email)
    // Read from this device's storage once the page is up; the server can't know it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiting(listWaiting())
  }, [here, isLoading, user?.email])

  if (!here || waiting.length === 0) return null

  const forget = (key: string) => {
    forgetWaiting(key)
    setWaiting(listWaiting())
  }

  return (
    <section aria-labelledby="waiting-title" className="border-b-2 border-brand-ink bg-brand-tint px-4 py-3 text-brand-ink lowercase">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <h2 id="waiting-title" className="font-display text-lg font-bold leading-tight">
          {waitingText(waiting.length)}
        </h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {waiting.map((w) => (
            <li key={w.key} className="flex flex-col gap-1.5 text-sm leading-snug">
              <p className="m-0">
                <strong className="normal-case [overflow-wrap:anywhere]">{w.title || "your plan"}</strong>: tap the link we emailed to{" "}
                <span className="normal-case [overflow-wrap:anywhere]">{w.email}</span>.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <Link href={w.path} className={`inline-flex min-h-[44px] items-center font-bold underline ${FOCUS}`}>
                  {w.kind === "plan" ? "open the plan" : "send the email again"}
                </Link>
                <button type="button" onClick={() => forget(w.key)} className={`min-h-[44px] border-0 bg-transparent p-0 font-bold underline ${FOCUS}`}>
                  forget it
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
