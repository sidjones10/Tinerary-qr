"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { isSideways, lockAxis, nearEdge, readFresh, SWIPE_OPENED_KEY } from "@/lib/side-swipe"

/**
 * Story 107: a plan's page opened by the last swipe on discover (or →)
 * goes back with a swipe right, as the swipe in came. Only on that page, only
 * a touch away from the screen's edges (the phone's own back gesture), clearly
 * sideways, and not on anything that scrolls sideways or takes typing.
 */
function scrollsSideways(el: HTMLElement | null): boolean {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.matches("input, textarea, select, [contenteditable], [role='dialog'], [role='slider']")) return true
    const style = getComputedStyle(node)
    if ((style.overflowX === "auto" || style.overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) return true
  }
  return false
}

export function SwipeBack() {
  const pathname = usePathname()
  useEffect(() => {
    let store: Storage | null = null
    try {
      store = sessionStorage
    } catch {
      return
    }
    if (!pathname || readFresh(store, SWIPE_OPENED_KEY) !== pathname) return
    let start: { x: number; y: number; lock: "x" | "y" | null } | null = null
    const onStart = (event: TouchEvent) => {
      start = null
      const t = event.touches[0]
      if (event.touches.length !== 1 || !t) return
      if (nearEdge(t.clientX, window.innerWidth) || scrollsSideways(event.target as HTMLElement | null)) return
      start = { x: t.clientX, y: t.clientY, lock: null }
    }
    const onMove = (event: TouchEvent) => {
      const t = event.touches[0]
      if (!start || !t) return
      start.lock ??= lockAxis(t.clientX - start.x, t.clientY - start.y)
    }
    const onEnd = (event: TouchEvent) => {
      const t = event.changedTouches[0]
      const from = start
      start = null
      if (!from || !t || from.lock === "y") return
      const dx = t.clientX - from.x
      if (dx <= 0 || !isSideways(dx, t.clientY - from.y)) return
      try {
        store?.removeItem(SWIPE_OPENED_KEY)
      } catch {
        // ignore
      }
      window.history.back()
    }
    window.addEventListener("touchstart", onStart, { passive: true })
    window.addEventListener("touchmove", onMove, { passive: true })
    window.addEventListener("touchend", onEnd, { passive: true })
    return () => {
      window.removeEventListener("touchstart", onStart)
      window.removeEventListener("touchmove", onMove)
      window.removeEventListener("touchend", onEnd)
    }
  }, [pathname])
  return null
}
