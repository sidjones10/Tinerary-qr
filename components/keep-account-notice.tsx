"use client"

import { useState } from "react"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { toast } from "@/hooks/use-toast"
import { usePendingDeletion } from "@/hooks/use-pending-deletion"
import { KEEP_BUTTON, bannerText, keptText } from "@/lib/account-deletion"

/** Pages where the notice stays out of the way. */
const NOT_HERE = ["/auth", "/privacy", "/terms", "/p/"]

/**
 * Story 36: while a deletion is pending, the signed-in person sees when it
 * will happen and the one button that stops it. Signing in alone does not.
 */
export function KeepAccountNotice({ everywhere = false }: { everywhere?: boolean }) {
  const path = usePathname() || "/"
  const here = !everywhere || !NOT_HERE.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`))
  const { scheduledFor, keep } = usePendingDeletion(here)
  const [busy, setBusy] = useState(false)
  if (!here || !scheduledFor) return null

  const onKeep = async () => {
    setBusy(true)
    const ok = await keep()
    setBusy(false)
    toast(ok ? { title: keptText } : { title: "that didn't work", description: "try again.", variant: "destructive" })
  }

  return (
    <div
      role="status"
      className={
        everywhere
          ? "flex flex-wrap items-center justify-center gap-3 border-b-2 border-brand-ink bg-brand-tint px-4 py-3 text-sm text-brand-ink lowercase"
          : "flex flex-col items-start gap-3 text-sm text-brand-ink lowercase"
      }
    >
      <p>{bannerText(scheduledFor)}</p>
      <Button onClick={onKeep} disabled={busy} className="min-h-[44px] lowercase">
        {KEEP_BUTTON}
      </Button>
    </div>
  )
}
