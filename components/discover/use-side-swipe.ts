"use client"

import { useLayoutEffect, useRef } from "react"
import { isSideways, lockAxis, nearEdge, type SideStep, type SwipeDirection } from "@/lib/side-swipe"

/**
 * Story 107: a sideways swipe that goes one step in or out (a place, a plan's
 * page). Only a touch that starts on a card counts, away from the screen's
 * outer edges (the phone's own back gesture), and only when it is clearly
 * more sideways than up or down, so scrolling the feed never triggers it.
 *
 * While the finger moves the card follows it; on release past the line it
 * slides on and the step happens, otherwise it snaps back. With reduced
 * motion nothing slides.
 */
export interface SideSwipeOptions {
  /** Where the touch started: whether it may start a swipe here (a card, not a button row of its own). */
  canStart: (target: HTMLElement) => boolean
  /**
   * The step a swipe in this direction would take, decided when the touch
   * starts (null: nothing of ours, such as the browser moving between a
   * plan's photos).
   */
  decide: (dir: SwipeDirection, target: HTMLElement) => SideStep | null
  /** The element that follows the finger. */
  mover: (target: HTMLElement) => HTMLElement | null
  onStep: (step: SideStep, target: HTMLElement) => void
}

interface Touch {
  x: number
  y: number
  target: HTMLElement
  lock: "x" | "y" | null
  left: SideStep | null
  right: SideStep | null
  moved: HTMLElement | null
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

function settle(el: HTMLElement | null, to: string, then?: () => void) {
  if (!el) {
    then?.()
    return
  }
  if (reduced()) {
    el.style.transition = ""
    el.style.transform = ""
    then?.()
    return
  }
  el.style.transition = "transform 160ms ease-out"
  el.style.transform = to
  window.setTimeout(() => {
    then?.()
    // Back in its place for whatever is shown next (the same card in a new list, or the page left behind).
    el.style.transition = ""
    el.style.transform = ""
  }, 170)
}

export function useSideSwipe(options: SideSwipeOptions) {
  const touch = useRef<Touch | null>(null)
  const opts = useRef(options)
  useLayoutEffect(() => {
    opts.current = options
  })

  const onTouchStart = (event: React.TouchEvent) => {
    touch.current = null
    if (event.touches.length > 1) return
    const t = event.touches[0] ?? event.changedTouches[0]
    const target = event.target as HTMLElement | null
    if (!t || !target?.closest) return
    if (nearEdge(t.clientX, window.innerWidth)) return
    if (!opts.current.canStart(target)) return
    touch.current = {
      x: t.clientX,
      y: t.clientY,
      target,
      lock: null,
      left: opts.current.decide("left", target),
      right: opts.current.decide("right", target),
      moved: null,
    }
  }

  const onTouchMove = (event: React.TouchEvent) => {
    const start = touch.current
    const t = event.touches[0]
    if (!start || !t) return
    if (event.touches.length > 1) {
      settle(start.moved, "")
      touch.current = null
      return
    }
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (!start.lock) start.lock = lockAxis(dx, dy)
    if (start.lock !== "x" || reduced()) return
    const step = dx < 0 ? start.left : start.right
    if (!step) {
      if (start.moved) start.moved.style.transform = ""
      return
    }
    start.moved ??= opts.current.mover(start.target)
    if (!start.moved) return
    start.moved.style.transition = "none"
    // Follows the finger, a little behind it, so it reads as a pull.
    start.moved.style.transform = `translateX(${Math.round(dx * 0.6)}px)`
  }

  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touch.current
    touch.current = null
    const t = event.changedTouches[0]
    if (!start || !t) return
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    const step = dx < 0 ? start.left : start.right
    // Up and down first, even one that drifts sideways, is a scroll.
    if (start.lock === "y" || !step || !isSideways(dx, dy)) {
      settle(start.moved, "")
      return
    }
    const moved = start.moved ?? (reduced() ? null : opts.current.mover(start.target))
    settle(moved, `translateX(${dx < 0 ? "-" : ""}40%)`, () => opts.current.onStep(step, start.target))
  }

  const onTouchCancel = () => {
    settle(touch.current?.moved ?? null, "")
    touch.current = null
  }

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel }
}
