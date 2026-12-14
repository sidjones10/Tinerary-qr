"use client"

import { SHARED_SWITCH_HINT, SHARED_SWITCH_LABEL } from "@/lib/shared-device"
import { sendLinkErrorText, type SendLinkError } from "@/lib/send-link"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

/**
 * Story 102: what went wrong, in true words. A server fault or being offline
 * gets a retry button; a bad address or too many tries does not need one.
 */
export function EmailStepError({ id, error, onRetry, busy }: { id: string; error: SendLinkError; onRetry: () => void; busy: boolean }) {
  const retry = error === "server" || error === "other" || error === "offline" || error === "mail"
  return (
    <div className="flex flex-col items-start gap-2">
      <p id={id} role="alert" className="text-[13px] font-semibold leading-[18px]">
        {sendLinkErrorText(error)}
      </p>
      {retry && (
        <button type="button" disabled={busy} onClick={onRetry} className={`min-h-[44px] rounded-full border-2 border-brand-ink bg-white px-4 text-sm font-bold text-brand-ink disabled:opacity-60 ${FOCUS}`}>
          try again
        </button>
      )}
    </div>
  )
}

/**
 * Story 102: staying signed in is the default. This switch is the visible way
 * to say the device is shared; then the sign-in ends when the browser closes.
 */
export function SharedDeviceSwitch({ shared, onChange }: { shared: boolean; onChange: (shared: boolean) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span id="shared-device-label" className="text-[13px] font-bold leading-[18px]">
          {SHARED_SWITCH_LABEL}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={shared}
          aria-labelledby="shared-device-label"
          aria-describedby="shared-device-hint"
          onClick={() => onChange(!shared)}
          className={`relative h-8 w-14 flex-none rounded-full border-2 border-brand-ink ${shared ? "bg-brand-ink" : "bg-white"} ${FOCUS}`}
        >
          <span aria-hidden="true" className={`absolute top-0.5 h-6 w-6 rounded-full border-2 border-brand-ink bg-white transition-[left] ${shared ? "left-[26px]" : "left-0.5"}`} />
        </button>
      </div>
      <p id="shared-device-hint" className="text-[13px] leading-[18px] text-brand-muted">
        {SHARED_SWITCH_HINT}
      </p>
    </div>
  )
}
