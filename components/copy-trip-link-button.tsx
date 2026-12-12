"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Link2 } from "lucide-react"
import { Button, type ButtonProps } from "@/components/ui/button"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { publicOrigin, tripShareUrl, tripUrl } from "@/lib/trip-link"

/**
 * The canonical URL for a trip: `/p/<slug>` on the public origin, with no
 * query string, so every share of the same trip is the same link. Without a
 * slug it is `/event/<id>`, which redirects to the short address.
 */
export function getCanonicalTripUrl(id: string, slug?: string | null): string {
  return tripUrl({ id, slug }, publicOrigin())
}

/** The link the owner sends: the plan's share link (story 89) when its token is known. */
export function getShareTripUrl(id: string, slug?: string | null, shareToken?: string | null): string {
  return tripShareUrl({ id, slug, shareToken }, publicOrigin())
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path (insecure context, permission denied).
  }
  try {
    const field = document.createElement("textarea")
    field.value = text
    field.setAttribute("readonly", "")
    field.style.position = "fixed"
    field.style.opacity = "0"
    document.body.appendChild(field)
    field.select()
    const ok = document.execCommand("copy")
    field.remove()
    return ok
  } catch {
    return false
  }
}

interface Props extends Omit<ButtonProps, "onClick" | "children"> {
  tripId: string
  /** The trip's slug, so the copied link is the short one. */
  slug?: string | null
  label?: string
}

/** Copies the trip's canonical link and says so, visibly and to screen readers. */
export function CopyTripLinkButton({ tripId, slug, label = "Copy link", className, ...buttonProps }: Props) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const handleClick = async () => {
    logGrowthEvent("share_tapped", tripId)
    countShare(tripId)
    const ok = await copyText(getCanonicalTripUrl(tripId, slug))
    setState(ok ? "copied" : "failed")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState("idle"), 4000)
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button type="button" onClick={handleClick} className={`min-h-[44px] ${className ?? ""}`} {...buttonProps}>
        {state === "copied" ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        {state === "copied" ? "Link copied" : label}
      </Button>
      <span role="status" className={state === "failed" ? "text-sm text-primary" : "sr-only"}>
        {state === "copied" && "Link copied to your clipboard."}
        {state === "failed" && `Couldn't copy. The link is ${getCanonicalTripUrl(tripId, slug)}`}
      </span>
    </div>
  )
}
