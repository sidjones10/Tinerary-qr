"use client"

import { useEffect, useState } from "react"

/**
 * How the person is moving around the page right now: "keys" (a mouse,
 * trackpad or keyboard) or "touch" (a finger). null until they do something,
 * and then the caller falls back on what the screen says it is.
 *
 * What a screen says about itself can be wrong. A Windows computer with a
 * touch screen and a mouse can report a finger as its only pointer, so a
 * media query alone told a mouse user to swipe. What the person last did is
 * the better answer, so it wins as soon as there is one.
 */
export type InputKind = "keys" | "touch"

export function useInputKind(): InputKind | null {
  const [kind, setKind] = useState<InputKind | null>(null)

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === "mouse") setKind("keys")
      else if (event.pointerType === "touch" || event.pointerType === "pen") setKind("touch")
    }
    const onKey = (event: KeyboardEvent) => {
      // A phone's on-screen keyboard sends key events too; only keys that
      // move around the page say a real keyboard is there.
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Tab"].includes(event.key)) setKind("keys")
    }
    const onWheel = () => setKind("keys")
    const onTouch = () => setKind("touch")
    window.addEventListener("pointermove", onPointer, { passive: true })
    window.addEventListener("pointerdown", onPointer, { passive: true })
    window.addEventListener("keydown", onKey)
    window.addEventListener("wheel", onWheel, { passive: true })
    window.addEventListener("touchstart", onTouch, { passive: true })
    return () => {
      window.removeEventListener("pointermove", onPointer)
      window.removeEventListener("pointerdown", onPointer)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("wheel", onWheel)
      window.removeEventListener("touchstart", onTouch)
    }
  }, [])

  return kind
}
