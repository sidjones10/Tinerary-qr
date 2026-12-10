"use client"

import { useRouter } from "next/navigation"
import { clearDraft, startReturnPath } from "@/lib/start-flow"

export const CLOSE_CONFIRM = "close without sending? this will be discarded."
export const CLOSE_EDIT_CONFIRM = "close without saving? your changes will be lost."

/**
 * Leaves the flow for wherever the person came from. When there is work that
 * has not been sent, it asks first; closing then discards that work.
 */
export function StartClose({ hasUnsavedChanges = false, editing = false }: { hasUnsavedChanges?: boolean; editing?: boolean }) {
  const router = useRouter()

  const close = () => {
    if (hasUnsavedChanges) {
      if (!window.confirm(editing ? CLOSE_EDIT_CONFIRM : CLOSE_CONFIRM)) return
      if (!editing) clearDraft()
    }
    router.push(startReturnPath())
  }

  return (
    <button
      type="button"
      onClick={close}
      className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 border-0 bg-transparent pl-3 text-[15px] font-semibold text-brand-ink"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
      close
    </button>
  )
}
