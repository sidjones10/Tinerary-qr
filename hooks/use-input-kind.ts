"use client"

import { useEffect, useState } from "react"

/**
 * How the person moves around discover, for which hints and on-screen
 * buttons to show: "keys" (arrow keys, a mouse or a trackpad) or "touch"
 * (a finger). null only before the page has run in the browser; the caller
 * then falls back on what the screen says about itself.
 *
 * Story 93: it is decided by what the device has, not by screen width and
 * not by what the screen reports about its pointer, which can be wrong (a
 * Windows touch-screen laptop reports a finger as its only pointer).
 *
 *   - A phone or tablet has touch and no keyboard: always "touch". Phones
 *     and tablets never see arrow-key instructions, whatever they send.
 *   - A computer with no touch screen has a keyboard: always "keys".
 *     Laptops never see "swipe up".
 *   - A computer with a touch screen has both. It gets "keys" (it has a
 *     keyboard), until the person touches the screen; then what they last
 *     used decides.
 */
export type InputKind = "keys" | "touch"

/** What the device has: "touch" only (phone, tablet), "keys" only, or "both" (a touch-screen computer). */
export type DeviceInput = "touch" | "keys" | "both"

export interface DeviceFacts {
  userAgent: string
  /** navigator.userAgentData.mobile, where the browser gives it. */
  mobileHint?: boolean | null
  maxTouchPoints: number
  /** matchMedia("(any-pointer: coarse)").matches */
  coarsePointer: boolean
}

// Phones and tablets. iPadOS says "Macintosh" but has a touch screen; no Mac does.
const PHONE_OR_TABLET = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|KFAPWI|PlayBook|BlackBerry|Opera Mini|IEMobile/i

export function deviceInput(facts: DeviceFacts): DeviceInput {
  const touch = facts.maxTouchPoints > 0 || facts.coarsePointer
  const ipad = /Macintosh/.test(facts.userAgent) && facts.maxTouchPoints > 1
  const phoneOrTablet = facts.mobileHint === true || PHONE_OR_TABLET.test(facts.userAgent) || ipad
  if (phoneOrTablet) return "touch"
  return touch ? "both" : "keys"
}

/** What to show on a device, given what the person last did there (null: nothing yet). */
export function inputKindFor(device: DeviceInput, last: InputKind | null): InputKind {
  if (device === "both") return last ?? "keys"
  return device
}

function readDevice(): DeviceInput {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  let coarse = false
  try {
    coarse = window.matchMedia("(any-pointer: coarse)").matches
  } catch {
    // Old browsers: maxTouchPoints is enough.
  }
  return deviceInput({
    userAgent: nav.userAgent ?? "",
    mobileHint: nav.userAgentData?.mobile ?? null,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    coarsePointer: coarse,
  })
}

export function useInputKind(): InputKind | null {
  const [device, setDevice] = useState<DeviceInput | null>(null)
  const [last, setLast] = useState<InputKind | null>(null)

  useEffect(() => {
    const found = readDevice()
    setDevice(found)
    // Only a computer with a touch screen changes its mind.
    if (found !== "both") return
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === "mouse") setLast("keys")
      else if (event.pointerType === "touch" || event.pointerType === "pen") setLast("touch")
    }
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Tab"].includes(event.key)) setLast("keys")
    }
    const onWheel = () => setLast("keys")
    const onTouch = () => setLast("touch")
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

  return device === null ? null : inputKindFor(device, last)
}
