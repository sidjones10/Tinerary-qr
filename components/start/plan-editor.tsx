"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { fetchPrivateAccount } from "@/lib/private-account"
import { STARTER_COLUMNS, toStarter } from "@/lib/starters"
import { useAuth } from "@/providers/auth-provider"
import { createItinerary } from "@/lib/itinerary-service"
import { compressImage, uploadImage } from "@/lib/storage-service"
import { sharedTripUrl } from "@/lib/trip-share"
import { fetchShareToken } from "@/lib/share-link"
import { tripPath } from "@/lib/trip-link"
import { LinkReady } from "@/components/start/link-ready"
import { NameStep } from "@/components/name-step"
import { useOwnName } from "@/hooks/use-own-name"
import { honestFailureText } from "@/lib/send-link"
import { SendGate } from "@/components/start/send-gate"
import { SuggestedStops } from "@/components/start/suggested-stops"
import { DeleteTrip } from "@/components/delete-trip"
import { DANGER_ZONE, leaveFlash } from "@/lib/trip-delete"
import { draftSaveRequest, markDraftSent, openPlan, saveDraftRow, saveTrip, tripChanges, type EditorSource, type OpenedStops } from "@/lib/draft-store"
import { createAutosaver, type Autosaver } from "@/lib/autosave"
import { getEnv } from "@/lib/env-validation"
import { logGrowthEvent } from "@/lib/growth"
import { AT_PARAM, noteJustSaved, notePlanOpened, parseMissing } from "@/lib/sitting-plan"
import { viewerTimeZone } from "@/lib/device-defaults"
import { findStreetAddress, takeStreetAddress } from "@/lib/stop-address"
import { ADDRESS_SWITCH_OFF, detailLine, NOTE_SWITCH_OFF, STEAL_LEFT_BEHIND } from "@/lib/who-sees"
import { COVER_COPY, coverHref } from "@/lib/cover-media"
import {
  addDay,
  addStop,
  allStops,
  blockedText,
  canRemoveDay,
  canSend,
  clearDraft,
  countLine,
  dayDateIso,
  dayDateText,
  deleteStop,
  draftFromStarter,
  startingVisibility,
  editStop,
  draftHref,
  saveStateText,
  START_HREF,
  loadSent,
  saveSent,
  sentHref,
  shareCard,
  endDateIso,
  loadDraft,
  normalizeDraft,
  movedText,
  moveStopToDay,
  parseKind,
  pickHref,
  readySummary,
  removeDay,
  saveDraft,
  changeEndDate,
  changeStartDate,
  clearUnsaved,
  forgetPendingRowId,
  pendingRowId,
  dateProblem,
  endFieldValue,
  loadUnsaved,
  saveUnsaved,
  typedDate,
  shiftStop,
  stopAfterEnter,
  stopCountText,
  stopsToSend,
  storedKind,
  type PlanDay,
  type PlanDraft,
  type PlanStop,
  type SaveState,
  type SendFailure,
  type SentPlan,
  type Visibility,
  MAKE_PUBLIC_NO,
  MAKE_PUBLIC_QUESTION,
  MAKE_PUBLIC_WARNING,
  MAKE_PUBLIC_YES,
  needsPublicConfirm,
  VISIBILITY_COPY,
} from "@/lib/start-flow"
import { StartClose } from "@/components/start/start-close"
import { BackLink, Spinner, Wordmark } from "@/components/start/start-chrome"

type Phase = "idle" | "sending" | "sent" | "failed"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const SMALL_BUTTON = `flex h-11 items-center justify-center gap-[5px] rounded-xl border-[1.5px] border-brand-line bg-white px-2.5 text-[13px] font-semibold text-brand-ink disabled:cursor-default disabled:opacity-40 ${FOCUS}`
const DETAIL_FIELD = `h-11 w-full min-w-0 rounded-xl border-[1.5px] border-[var(--brand-field)] bg-white px-3 text-base text-brand-ink placeholder:text-brand-muted ${FOCUS}`
const FIELD_LABEL = "flex items-center gap-1.5 text-sm font-semibold leading-5"
const OUTLINE_PILL = `flex h-12 items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-[22px] text-[15px] font-semibold text-brand-ink ${FOCUS}`

function Icon({ children, size = 16, width = 2 }: { children: ReactNode; size?: number; width?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      {children}
    </svg>
  )
}

const PLUS = <path d="M12 5v14M5 12h14" />
const CROSS = <path d="M6 6l12 12M18 6L6 18" />
const CALENDAR = (
  <>
    <rect x="3.5" y="5" width="17" height="15" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </>
)
const PIN = (
  <>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </>
)
const CHECK = <path d="M5 12.5l4.5 4.5L19 7.5" />

/**
 * Reads as its placeholder until touched, then becomes the browser's own date
 * or time picker.
 *
 * While the cursor is in it, the field itself is the truth: it shows what is
 * being typed and nothing outside writes into it. A value is handed on only
 * once it is complete, so a half-typed date ("03/08/2", which the browser
 * reports as the year 2, or as nothing at all) never clears or changes
 * anything else.
 */
function PickerField({
  id,
  type,
  value,
  placeholder,
  className,
  onChange,
}: {
  id: string
  type: "date" | "time"
  value: string
  placeholder: string
  className: string
  onChange: (value: string) => void
}) {
  const [focused, setFocused] = useState(false)
  const [typing, setTyping] = useState(value)
  const shown = focused ? typing : value
  // Always the browser's own date or time field, so tabbing in and typing
  // works. Its "mm/dd/yyyy" is hidden behind the placeholder until it is used.
  const resting = !focused && !shown
  return (
    <span className="relative block w-full min-w-0">
      <input
        id={id}
        type={type}
        data-missing={id === "plan-date" ? "date" : undefined}
        value={shown}
        onFocus={() => {
          setTyping(value)
          setFocused(true)
        }}
        onBlur={(e) => {
          setFocused(false)
          // Left empty on purpose (not half-typed): that clears this one value.
          if (!typing && value && !e.target.validity.badInput) onChange("")
        }}
        onChange={(e) => {
          const next = e.target.value
          setTyping(next)
          const complete = type === "date" ? typedDate(next) : next
          if (complete) onChange(complete)
          // A picker's own "clear", on a browser that never gave the field the cursor.
          else if (!next && value && document.activeElement !== e.target && !e.target.validity.badInput) onChange("")
        }}
        className={`${className} ${resting ? "!text-transparent" : ""}`}
      />
      {resting && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-0 flex items-center text-base text-brand-muted ${className.includes("brand-field") ? "pl-[15.5px]" : "pl-[13.5px]"}`}>
          {placeholder}
        </span>
      )}
    </span>
  )
}

const ADDRESS_OK_KEY = "tinerary.start.address-ok"

function addressAnswered(key: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(ADDRESS_OK_KEY) || "[]") as string[]).includes(key)
  } catch {
    return false
  }
}

function rememberAddressAnswer(key: string) {
  try {
    const seen = JSON.parse(localStorage.getItem(ADDRESS_OK_KEY) || "[]") as string[]
    localStorage.setItem(ADDRESS_OK_KEY, JSON.stringify([...seen, key].slice(-200)))
  } catch {
    // Private mode: asked again next visit, nothing worse.
  }
}

/**
 * Story 63: an address typed into a stop's name or note, on a public plan,
 * is asked about once: "hide it from people who aren't on the plan?". Yes
 * moves it into the stop's address, which people who find the plan on
 * discover don't see.
 */
function AddressPrompt({ stop, onHide }: { stop: PlanStop; onHide: (patch: Partial<Omit<PlanStop, "id">>) => void }) {
  const field = findStreetAddress(stop.name) ? "name" : findStreetAddress(stop.note) ? "note" : null
  const found = field ? findStreetAddress(stop[field]) : null
  const key = found ? `${stop.id}|${found.toLowerCase()}` : ""
  const [answered, setAnswered] = useState<string[]>([])
  if (!found || answered.includes(key) || addressAnswered(key)) return null

  const leave = () => {
    rememberAddressAnswer(key)
    setAnswered((list) => [...list, key])
  }
  const hide = () => {
    const taken = takeStreetAddress(stop[field!])
    if (!taken) return
    const address = stop.address.trim() ? `${taken.address}, ${stop.address.trim()}` : taken.address
    rememberAddressAnswer(key)
    setAnswered((list) => [...list, key])
    onHide({ [field!]: taken.rest, address })
  }
  const id = `address-prompt-${stop.id}`
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2 rounded-[14px] border-[1.5px] border-brand-ink bg-brand-tint px-3 py-2.5 md:ml-[42px]">
      <p id={id} className="text-sm font-semibold leading-5">
        this looks like an address. hide it from people who aren’t on the plan?
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={hide} className={`h-11 rounded-full border-2 border-brand-ink bg-brand px-4 text-sm font-bold text-brand-ink ${FOCUS}`}>
          hide it
        </button>
        <button type="button" onClick={leave} className={`h-11 rounded-full border-[1.5px] border-[var(--brand-field)] bg-white px-4 text-sm font-semibold text-brand-ink ${FOCUS}`}>
          leave it
        </button>
      </div>
    </div>
  )
}

/** Story 63: on a public plan, "show exact addresses to everyone". Off by default. */
function AddressesSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-brand-ink px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="show-addresses" className="text-[15px] font-semibold leading-5">
          show exact addresses to everyone
        </label>
        <button
          id="show-addresses"
          type="button"
          role="switch"
          aria-checked={on}
          aria-describedby="show-addresses-note"
          onClick={() => onChange(!on)}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-brand-ink transition ${on ? "bg-brand" : "bg-white"} ${FOCUS}`}
        >
          <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-brand-ink transition ${on ? "translate-x-7" : "translate-x-1"}`} />
        </button>
      </div>
      <p id="show-addresses-note" className="text-[13px] leading-[18px] text-brand-muted">
        {on
          ? "anyone who finds this on discover sees every address."
          : ADDRESS_SWITCH_OFF}
      </p>
    </div>
  )
}

/** Story 90: on a public plan, "show notes to everyone". Off by default. */
function NotesSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border-[1.5px] border-brand-ink px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="show-notes" className="text-[15px] font-semibold leading-5">
          show notes to everyone
        </label>
        <button
          id="show-notes"
          type="button"
          role="switch"
          aria-checked={on}
          aria-describedby="show-notes-note"
          onClick={() => onChange(!on)}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-brand-ink transition ${on ? "bg-brand" : "bg-white"} ${FOCUS}`}
        >
          <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-brand-ink transition ${on ? "translate-x-7" : "translate-x-1"}`} />
        </button>
      </div>
      <p id="show-notes-note" className="text-[13px] leading-[18px] text-brand-muted">
        {on ? "anyone who finds this on discover sees every note." : NOTE_SWITCH_OFF}
      </p>
    </div>
  )
}

export function StopRow({
  stop,
  number,
  label,
  open,
  first,
  last,
  dayDate,
  days,
  dayId,
  onToggle,
  onEdit,
  onEnter,
  onShift,
  onDelete,
  onMove,
  hidesAddresses = false,
  addressLine,
  noteLine,
}: {
  stop: PlanStop
  number: number
  /** "day 2 stop 1", or "stop 1" on an event. */
  label: string
  open: boolean
  first: boolean
  last: boolean
  /** The day's date, or "" when the trip has none: a time needs a day to sit on. */
  dayDate: string | null
  /** The trip's days for "move to"; null on an event, which has one list. */
  days: PlanDay[] | null
  dayId: string
  onToggle: () => void
  onEdit: (patch: Partial<Omit<PlanStop, "id">>) => void
  onEnter: () => void
  onShift: (by: -1 | 1) => void
  /** Left out when the stop isn't theirs to delete (story 118). */
  onDelete?: () => void
  onMove: (dayId: string, dayNumber: number) => void
  /** Story 63: a public plan that keeps exact addresses to the people on it. */
  hidesAddresses?: boolean
  /** Story 103: who sees the address and the note, said under each. */
  addressLine: string
  noteLine: string
}) {
  const panelId = `stop-details-${stop.id}`
  return (
    <li className="flex flex-col gap-2.5 rounded-[18px] border-[1.5px] border-brand-line bg-white p-2 md:p-3">
      <div className="flex items-center gap-1.5 md:gap-2.5">
        <span
          aria-hidden="true"
          className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand-ink text-[13px] font-bold text-white md:h-[30px] md:w-[30px] md:text-sm"
        >
          {number}
        </span>
        <input
          id={`stop-name-${stop.id}`}
          type="text"
          aria-label={`${label} name`}
          placeholder="name this stop"
          value={stop.name}
          maxLength={120}
          enterKeyHint="next"
          onChange={(e) => onEdit({ name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return
            e.preventDefault()
            onEnter()
          }}
          className={`h-11 min-w-0 flex-1 rounded-xl border-[1.5px] border-transparent bg-brand-tint px-2.5 text-base font-semibold text-brand-ink placeholder:font-normal placeholder:text-brand-muted md:px-3 md:text-[17px] ${FOCUS}`}
        />
        <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`${open ? "close" : "details for"} ${label}`} onClick={onToggle} className={`${SMALL_BUTTON} flex-none`}>
          <span className={open ? "rotate-180" : ""}>
            <Icon size={15} width={2.5}>
              <path d="M6 9l6 6 6-6" />
            </Icon>
          </span>
          {open ? "close" : "details"}
        </button>
      </div>

      {hidesAddresses && (
        <AddressPrompt
          stop={stop}
          onHide={(patch) => {
            onEdit(patch)
            if (patch.name === "") document.getElementById(`stop-name-${stop.id}`)?.focus()
          }}
        />
      )}

      {open && (
        <div id={panelId} className="flex flex-col gap-3 px-1 pb-1.5 pt-0.5 md:pl-[42px]">
          <p className="text-[13px] leading-[18px] text-brand-muted">all optional. skip what you don’t know yet.</p>
          <div className="grid grid-cols-[136px_minmax(0,1fr)] gap-2.5 md:grid-cols-[144px_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`stop-time-${stop.id}`} className={FIELD_LABEL}>
                <Icon>
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M12 7.5V12l3 2" />
                </Icon>
                time
              </label>
              <PickerField
                id={`stop-time-${stop.id}`}
                type="time"
                value={stop.time}
                placeholder="add a time"
                onChange={(time) => onEdit({ time })}
                className={DETAIL_FIELD}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`stop-address-${stop.id}`} className={FIELD_LABEL}>
                <Icon>{PIN}</Icon>
                address
              </label>
              <input
                id={`stop-address-${stop.id}`}
                type="text"
                placeholder="add an address"
                value={stop.address}
                maxLength={200}
                onChange={(e) => onEdit({ address: e.target.value })}
                aria-describedby={`stop-address-note-${stop.id}`}
                className={DETAIL_FIELD}
              />
              <p id={`stop-address-note-${stop.id}`} className="text-[13px] leading-[18px] text-brand-muted">
                {addressLine}
              </p>
            </div>
            <div className="col-span-2 flex min-w-0 flex-col gap-1.5 md:col-span-1">
              <label htmlFor={`stop-note-${stop.id}`} className={FIELD_LABEL}>
                <Icon>
                  <path d="M5 7h14M5 12h14M5 17h9" />
                </Icon>
                note
              </label>
              <input
                id={`stop-note-${stop.id}`}
                type="text"
                placeholder="add a note"
                value={stop.note}
                maxLength={280}
                onChange={(e) => onEdit({ note: e.target.value })}
                aria-describedby={`stop-note-line-${stop.id}`}
                className={DETAIL_FIELD}
              />
              <p id={`stop-note-line-${stop.id}`} className="text-[13px] leading-[18px] text-brand-muted">
                {noteLine}
              </p>
            </div>
          </div>
          {stop.time && dayDate === "" && (
            <p className="text-[13px] leading-[18px] text-brand-muted">the time shows once there is a date to put it on.</p>
          )}

          <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:justify-between">
            {days && (
              <div role="group" aria-label={`move ${label} to`} className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold leading-5">move to</span>
                <div className="flex flex-wrap gap-2">
                  {days.map((day, index) => {
                    const here = day.id === dayId
                    return (
                      <button
                        key={day.id}
                        type="button"
                        aria-pressed={here}
                        onClick={() => !here && onMove(day.id, index + 1)}
                        className={`h-11 rounded-full px-4 text-sm font-semibold text-brand-ink ${FOCUS} ${
                          here ? "bg-brand border-2 border-brand-ink" : "border-[1.5px] border-[var(--brand-field)] bg-white"
                        }`}
                      >
                        day {index + 1}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 md:flex">
              <button type="button" disabled={first} aria-label={`move ${label} up`} onClick={() => onShift(-1)} className={`${SMALL_BUTTON} md:px-3.5`}>
                <Icon size={15} width={2.5}>
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </Icon>
                up
              </button>
              <button type="button" disabled={last} aria-label={`move ${label} down`} onClick={() => onShift(1)} className={`${SMALL_BUTTON} md:px-3.5`}>
                <Icon size={15} width={2.5}>
                  <path d="M12 5v14M6 13l6 6 6-6" />
                </Icon>
                down
              </button>
              {onDelete && (
                <button type="button" aria-label={`delete ${label}`} onClick={onDelete} className={`${SMALL_BUTTON} md:px-3.5`}>
                  <Icon size={15} width={2.5}>
                    {CROSS}
                  </Icon>
                  delete
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

const VISIBILITY: { value: Visibility; title: string; detail: string; icon: ReactNode }[] = [
  {
    value: "private",
    ...VISIBILITY_COPY.private,
    icon: (
      <>
        <rect x="5" y="11" width="14" height="9" rx="2.5" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </>
    ),
  },
  {
    value: "public",
    ...VISIBILITY_COPY.public,
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M15.5 8.5l-2 5-5 2 2-5z" />
      </>
    ),
  },
]

function WhoCanSeeIt({ value, onChange }: { value: Visibility | null; onChange: (value: Visibility) => void }) {
  // Going public is asked about once; going private is not.
  const [asking, setAsking] = useState(false)
  const choose = (next: Visibility) => {
    if (next === value) return
    if (needsPublicConfirm(value, next)) {
      setAsking(true)
      return
    }
    setAsking(false)
    onChange(next)
  }
  return (
    <div role="group" aria-labelledby="who-can-see-it" className="flex flex-col gap-3 md:gap-2.5">
      <h2 id="who-can-see-it" className="font-display text-[22px] font-bold leading-7 md:mt-1 md:font-sans md:text-sm md:font-semibold md:leading-5">
        who can see it
      </h2>
      {value === null && <p className="text-sm leading-5 text-brand-muted">not shared yet: only you can open it. pick one to share it.</p>}
      <div className="flex flex-col gap-2.5">
        {VISIBILITY.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => choose(option.value)}
              className={`flex min-h-[64px] w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] px-3.5 py-3 text-left text-brand-ink ${FOCUS} ${
                on ? "bg-brand border-2 border-brand-ink" : "border-[1.5px] border-[var(--brand-field)] bg-white"
              }`}
            >
              <Icon size={22}>{option.icon}</Icon>
              <span className="flex min-w-0 flex-[1_1_150px] flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-5">{option.title}</span>
                <span className={`text-[13px] leading-[18px] ${on ? "text-brand-ink" : "text-brand-muted"}`}>{option.detail}</span>
              </span>
              {on && (
                <span className="ml-auto inline-flex h-6 flex-none items-center gap-1 rounded-full bg-white pl-1.5 pr-[9px] text-xs font-bold">
                  <Icon size={14} width={3}>
                    {CHECK}
                  </Icon>
                  selected
                </span>
              )}
            </button>
          )
        })}
      </div>
      {asking && (
        <div role="alertdialog" aria-labelledby="make-public-question" aria-describedby="make-public-warning" className="flex flex-col gap-2.5 rounded-[18px] border-2 border-brand-ink bg-white p-3.5">
          <p id="make-public-question" className="font-display text-lg font-bold leading-6">
            {MAKE_PUBLIC_QUESTION}
          </p>
          <p id="make-public-warning" className="text-sm leading-5 text-brand-muted">
            {MAKE_PUBLIC_WARNING}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              autoFocus
              onClick={() => {
                setAsking(false)
                onChange("public")
              }}
              className={`bg-brand flex min-h-[48px] flex-1 items-center justify-center rounded-full border-2 border-brand-ink px-4 font-display text-base font-bold ${FOCUS}`}
            >
              {MAKE_PUBLIC_YES}
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={`flex min-h-[48px] flex-1 items-center justify-center rounded-full border-2 border-brand-ink bg-white px-4 font-display text-base font-bold ${FOCUS}`}
            >
              {MAKE_PUBLIC_NO}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** A data URL back into a file, to upload once there is an account to upload it to. */
function coverFile(dataUrl: string): File | null {
  // Decoded by hand: fetching a data: address is blocked by the site's content policy.
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUrl)
  if (!match) return null
  try {
    const binary = atob(match[2])
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return new File([bytes], `cover.${match[1] === "image/png" ? "png" : "jpg"}`, { type: match[1] })
  } catch {
    return null
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function Skeleton({ label }: { label: string }) {
  return (
    <>
      <div role="status" className="flex items-center gap-2.5 px-5 pb-3.5 pt-3 text-[15px] font-semibold md:px-0 md:pt-0 md:text-base">
        <Spinner />
        {label}
      </div>
      <div aria-hidden="true" className="flex animate-pulse flex-col gap-3.5 px-5 md:px-0">
        <div className="h-[150px] rounded-3xl bg-[var(--brand-disabled)]" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-12 rounded-[14px] bg-brand-tint" />
          <div className="h-12 rounded-[14px] bg-brand-tint" />
        </div>
        {[0, 1].map((n) => (
          <div key={n} className="flex flex-col gap-3.5">
            <div className="mt-2.5 h-7 w-2/5 rounded-[14px] bg-[var(--brand-disabled)]" />
            <div className="h-[62px] rounded-[18px] border-[1.5px] border-brand-line bg-brand-tint" />
            <div className="h-[62px] rounded-[18px] border-[1.5px] border-brand-line bg-brand-tint" />
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * Step 3 of 3: the editable trip or event. A trip is a stack of days, each
 * with its stops; an event is one list with one optional date. The draft
 * lives in this browser until it is sent, so making an account on the way
 * does not lose it.
 */
export function PlanEditor() {
  const params = useSearchParams()
  const router = useRouter()
  const { user, session, isLoading: authLoading } = useAuth()
  const kindParam = parseKind(params?.get("type"))
  const starterSlug = params?.get("starter") || null
  const sendOnArrival = params?.get("send") === "1"
  // Story 94: "just save it" makes the plan and opens it, with no share sheet.
  const arrivedToOpen = params?.get("then") === "open"
  const afterSend = useRef<"share" | "open">(arrivedToOpen ? "open" : "share")
  // Story 117: which missing part to open at, from the card on home.
  const openAt = useRef<ReturnType<typeof parseMissing>>(null)
  const [sendMode, setSendMode] = useState<"share" | "open">(arrivedToOpen ? "open" : "share")
  // A saved draft, a made trip, or an id from an old /create address.
  const ref = { draft: params?.get("draft") || null, edit: params?.get("edit") || null, id: params?.get("id") || null }
  const opening = Boolean(ref.draft || ref.edit || ref.id)

  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const ownName = useOwnName(phase === "sent")
  const [sent, setSent] = useState<SentPlan | null>(null)
  const [failure, setFailure] = useState<SendFailure>("other")
  // Signed out and "add people" was tapped: the one question is on the screen.
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState("")
  const [openStop, setOpenStop] = useState<string | null>(null)
  const [coverError, setCoverError] = useState("")
  const focusStop = useRef<string | null>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const autoSent = useRef(false)
  const shareLogged = useRef(false)
  const [source, setSource] = useState<EditorSource>({ mode: "new" })
  // Private: only the owner can open it. Kept until they pick who can see it.
  const [isPrivate, setIsPrivate] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [saveTick, setSaveTick] = useState(0)
  const [missing, setMissing] = useState(false)
  const [savingEdits, setSavingEdits] = useState(false)
  const [editError, setEditError] = useState("")
  const opened = useRef(false)
  // Story 62: a draft built here (not resumed) starts public, or private for a private account.
  const freshDraft = useRef(false)
  const visibilityPicked = useRef(false)
  const saver = useRef<Autosaver<PlanDraft> | null>(null)
  const mounted = useRef(true)
  // Who is signed in right now, for saves that run outside a render.
  const account = useRef({ userId: "", accessToken: "" })
  // The draft as it is on the screen, and the last one sent on the way out.
  const onScreen = useRef<PlanDraft | null>(null)
  const handedOver = useRef<PlanDraft | null>(null)
  // What the row held when it was opened, so saving writes back no less.
  const store = useRef({ draftId: null as string | null, baseContent: null as unknown, extras: {} as Record<string, unknown>, stopIds: [] as string[], opened: null as OpenedStops | null, date: "", wasPrivate: false, timeZone: null as string | null })
  // True once the plan holds work that has not been sent: edits made here, or
  // an earlier unsent plan picked back up.
  const [edited, setEdited] = useState(false)

  // Build the draft once: resume the saved one when it matches, otherwise
  // start from the chosen starter (or from scratch).
  useEffect(() => {
    let cancelled = false
    // Back on the tab after pasting the link somewhere: show the link again.
    const already = loadSent(params?.get("sent"))
    if (already) {
      setSent(already)
      setPhase("sent")
      return
    }
    if (opening) return
    // Back from an emailed link, maybe on another device: the plan that was
    // being sent is waiting on the server. It is the one to send, whatever
    // else this browser was holding.
    const claim = params?.get("claim")
    if (claim && sendOnArrival) {
      const use = (waiting: PlanDraft | null) => {
        if (cancelled) return
        const found = waiting ?? loadDraft() ?? draftFromStarter(kindParam, null)
        if (waiting) saveDraft(waiting)
        setDraft(found)
        setEdited(true)
      }
      fetch(`/api/start/pending?token=${encodeURIComponent(claim)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => use(body?.draft ? normalizeDraft(body.draft) : null))
        .catch(() => use(null))
      return () => {
        cancelled = true
      }
    }
    const saved = loadDraft()
    if (saved && (sendOnArrival || (saved.starter === starterSlug && saved.kind === kindParam))) {
      setDraft(saved)
      setEdited(true)
      return
    }
    // Not the draft this browser was holding: it gets a row of its own.
    forgetPendingRowId()
    if (!starterSlug) {
      freshDraft.current = true
      setDraft(draftFromStarter(kindParam, null))
      return
    }
    createClient()
      .from("plan_starters")
      .select(STARTER_COLUMNS)
      .eq("slug", starterSlug)
      .eq("is_active", true)
      .maybeSingle()
      .then(({ data }: { data: any }) => {
        if (cancelled) return
        freshDraft.current = true
        setDraft(draftFromStarter(kindParam, data ? toStarter(data) : null))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Open a saved draft or a made trip. It is theirs alone, so this waits for the account.
  useEffect(() => {
    if (!opening || opened.current || authLoading) return
    if (!user) {
      router.replace(`/auth?redirectTo=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      return
    }
    opened.current = true
    openPlan(createClient(), user.id, ref)
      .then((plan) => {
        if (!plan) return setMissing(true)
        store.current = {
          draftId: plan.source.mode === "draft" ? plan.source.id : null,
          baseContent: plan.baseContent,
          extras: plan.extras,
          stopIds: plan.stopIds,
          opened: { draft: plan.draft, order: plan.order },
          date: plan.draft.date,
          timeZone: plan.timeZone,
          wasPrivate: plan.isPrivate,
        }
        setSource(plan.source)
        setIsPrivate(plan.isPrivate)
        // Story 117: opened, so it isn't sitting. From home's card it opens at what's missing.
        if (plan.source.mode !== "new") notePlanOpened(plan.source.id)
        openAt.current = parseMissing(params?.get(AT_PARAM))
        // Typing from this browser that never reached the server (the page was
        // closed or reloaded first) is newer than the row: open that, and save it.
        const unsaved = plan.source.mode === "draft" ? loadUnsaved(plan.source.id) : null
        if (unsaved) {
          setDraft(unsaved.hasCover ? unsaved.draft : { ...unsaved.draft, cover: plan.draft.cover })
          setEdited(true)
        } else {
          setDraft(plan.draft)
          if (plan.source.mode === "draft") setSaveState("saved")
        }
        if (params?.get("stolen") === "1") setMessage(`this is your copy. ${STEAL_LEFT_BEHIND} change anything; the original stays the same.`)
      })
      .catch(() => setMissing(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, authLoading, user])

  // A private account's new plans start private. Read once, as soon as both the
  // account and a fresh draft are here; never over a choice already made.
  useEffect(() => {
    if (!user || !draft || !freshDraft.current || visibilityPicked.current || source.mode !== "new") return
    freshDraft.current = false
    fetchPrivateAccount(user.id)
      .then((privateAccount) => {
        if (!mounted.current || visibilityPicked.current) return
        const visibility = startingVisibility(privateAccount)
        setDraft((current) => (current && current.visibility !== visibility ? { ...current, visibility } : current))
      })
      .catch(() => {})
  }, [user, draft, source.mode])

  const update = useCallback((patch: Partial<PlanDraft>, note = "") => {
    setDraft((current) => {
      if (!current) return current
      const next = { ...current, ...patch }
      // Kept in this browser until the server has it: the whole draft while it
      // has no row of its own, and after that whatever no save has confirmed yet.
      if (store.current.draftId) saveUnsaved(store.current.draftId, next)
      else if (!opening) saveDraft(next)
      return next
    })
    setMessage(note)
    setEdited(true)
  }, [])

  // Opened from home's card: go to the part that's missing, once it is on screen.
  useEffect(() => {
    if (!openAt.current || !draft) return
    const target = document.querySelector<HTMLElement>(`[data-missing="${openAt.current}"]:not([disabled])`)
    openAt.current = null
    target?.scrollIntoView({ block: "center" })
    target?.focus({ preventScroll: true })
  }, [draft])

  // A stop that was just added gets the cursor.
  useEffect(() => {
    if (!focusStop.current) return
    document.getElementById(`stop-name-${focusStop.current}`)?.focus()
    focusStop.current = null
  })

  account.current = { userId: user?.id ?? "", accessToken: session?.access_token ?? "" }
  onScreen.current = draft

  // One save of the draft as it stood when the save started. It never writes
  // anything back into what is being typed.
  const saveNow = useCallback(async (snapshot: PlanDraft, signal: AbortSignal) => {
    const userId = account.current.userId
    if (!userId) throw new Error("signed out")
    let current = snapshot
    if (current.kind === "trip" && current.cover.startsWith("data:")) {
      const file = coverFile(current.cover)
      const uploaded = file ? await uploadImage(file, "itinerary-images", "covers").catch(() => null) : null
      if (uploaded?.success && uploaded.url) {
        const url = uploaded.url
        const before = current.cover
        current = { ...current, cover: url }
        // Only the photo, and only if it is still the one that was uploaded.
        if (mounted.current) setDraft((d) => (d && d.cover === before ? { ...d, cover: url } : d))
      }
    }
    const id = await saveDraftRow(createClient(), userId, store.current.draftId, current, store.current.baseContent, signal, store.current.draftId ? undefined : pendingRowId())
    if (!store.current.draftId) {
      store.current.draftId = id
      // It is already open here: the new address must not load it over what is being typed.
      opened.current = true
      clearDraft()
      // Typed while the first save was on its way: keep it in this browser until its own save lands.
      if (onScreen.current && onScreen.current !== snapshot) saveUnsaved(id, onScreen.current)
      if (!mounted.current) return
      setSource({ mode: "draft", id })
      // The address is the draft now, so a reload or another device opens the same one.
      window.history.replaceState(null, "", draftHref(id))
    }
  }, [])

  if (!saver.current) {
    saver.current = createAutosaver<PlanDraft>({
      save: saveNow,
      onState: (state) => {
        // Everything typed is on the server: the copy kept in this browser is no longer needed.
        if (state === "saved" && store.current.draftId) clearUnsaved(store.current.draftId)
        if (mounted.current) setSaveState(state)
      },
    })
  }

  // Signed in, a draft saves itself: a new row on the first change, the same row after.
  useEffect(() => {
    if (!draft || !user || !edited || phase !== "idle" || source.mode === "trip" || sendOnArrival) {
      saver.current?.cancel()
      return
    }
    saver.current?.changed(draft)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, user, edited, phase, source.mode])

  // Leaving must not cost the last thing typed. The autosave waits for a pause
  // in typing, so on the way out whatever it has not sent yet is sent at once,
  // in a request the browser finishes after the page is gone.
  useEffect(() => {
    mounted.current = true
    const leave = () => {
      const { userId, accessToken } = account.current
      const id = store.current.draftId
      // No row yet: the whole draft is in this browser and opens again from there.
      if (!id || !userId || !accessToken) return
      const unsaved = saver.current?.handOver()
      // Hiding and unloading both fire on the way out: send it once.
      if (!unsaved || unsaved === handedOver.current) return
      handedOver.current = unsaved
      const env = getEnv()
      const { url, init } = draftSaveRequest(
        { url: env.NEXT_PUBLIC_SUPABASE_URL, anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, accessToken },
        userId,
        id,
        unsaved,
        store.current.baseContent,
      )
      fetch(url, init).catch(() => {})
    }
    const hidden = () => {
      if (document.visibilityState === "hidden") leave()
    }
    window.addEventListener("pagehide", leave)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      window.removeEventListener("pagehide", leave)
      document.removeEventListener("visibilitychange", hidden)
      // Going to another page of the site: the app keeps running, so an ordinary save finishes.
      mounted.current = false
      saver.current?.flush()
    }
  }, [])

  const send = useCallback(async () => {
    if (!draft || phase === "sending" || phase === "sent" || !canSend(draft) || source.mode === "trip") return
    if (!store.current.draftId) saveDraft(draft)
    if (!user) {
      // One question, right here: an email address. The plan stays on the screen.
      setAsking(true)
      return
    }
    setPhase("sending")
    window.scrollTo(0, 0)
    const opening = afterSend.current === "open"
    const fail = (why: SendFailure) => {
      if (opening) {
        // "just save it": back to the plan, which is all still there, with what went wrong.
        setPhase("idle")
        setMessage(
          why === "photo"
            ? "your cover photo didn’t upload. try again, or remove it and save."
            : why === "words"
              ? "something in this plan goes against the community guidelines. change it, then save."
              : honestFailureText(),
        )
        return
      }
      setFailure(why)
      setPhase("failed")
    }

    let imageUrl: string | undefined
    if (draft.kind === "trip" && /^https?:/.test(draft.cover)) {
      imageUrl = draft.cover
    } else if (draft.kind === "trip" && draft.cover) {
      const file = coverFile(draft.cover)
      const uploaded = file ? await uploadImage(file, "itinerary-images", "covers").catch(() => null) : null
      if (!uploaded?.success || !uploaded.url) return fail("photo")
      imageUrl = uploaded.url
    }

    // No date picked means none is stored: the trip page says "no date yet".
    const startDate = draft.date || undefined
    const result = await createItinerary(user.id, {
      // What a draft from the old form carries that this screen does not show.
      ...store.current.extras,
      title: draft.title.trim(),
      location: draft.place.trim(),
      startDate,
      endDate: startDate ? endDateIso(draft) : undefined,
      kind: storedKind(draft.kind),
      type: storedKind(draft.kind),
      // The link always works; discover is the organiser's choice.
      isPublic: !isPrivate,
      showOnDiscover: draft.visibility === "public",
      showExactAddresses: draft.visibility === "public" && draft.showAddresses === true,
      showNotesPublic: draft.visibility === "public" && draft.showNotes === true,
      imageUrl,
      activities: stopsToSend(draft),
    }).catch(() => null)
    if (!result?.success || !result.itinerary) return fail(/community guidelines/i.test(result?.error || "") ? "words" : "other")

    if (opening) {
      // "just save it": the plan is made; open it. Nobody is asked, no link is shown.
      if (store.current.draftId) {
        clearUnsaved(store.current.draftId)
        await markDraftSent(createClient(), user.id, store.current.draftId).catch(() => {})
      }
      await noteJustSaved(result.itinerary.id)
      clearDraft()
      setEdited(false)
      router.replace(tripPath({ id: result.itinerary.id, slug: result.itinerary.slug }))
      return
    }

    // Story 89: what is sent is the plan's share link, which never changes.
    const shareToken = await fetchShareToken(result.itinerary.id)
    const made: SentPlan = {
      ...shareCard(draft),
      id: result.itinerary.id,
      url: sharedTripUrl(result.itinerary.id, window.location.origin, result.itinerary.slug, shareToken),
    }
    saveSent(made)
    setSent(made)
    if (store.current.draftId) {
      clearUnsaved(store.current.draftId)
      await markDraftSent(createClient(), user.id, store.current.draftId).catch(() => {})
    }
    clearDraft()
    setEdited(false)
    setPhase("sent")
    // The address remembers what was sent, so a reload shows the link, not a blank editor.
    window.history.replaceState(null, "", sentHref(made.kind, made.id))
  }, [draft, phase, router, user, source.mode, isPrivate])

  // A made trip: write the changes to it and go back to its page.
  const saveEdits = useCallback(async () => {
    if (!draft || !user || source.mode !== "trip" || savingEdits || !canSend(draft)) return
    setSavingEdits(true)
    setEditError("")
    try {
      let current = draft
      if (current.kind === "trip" && current.cover.startsWith("data:")) {
        const file = coverFile(current.cover)
        const uploaded = file ? await uploadImage(file, "itinerary-images", "covers").catch(() => null) : null
        if (!uploaded?.success || !uploaded.url) throw new Error("photo")
        current = { ...current, cover: uploaded.url }
      }
      const changes = tripChanges(current, store.current.stopIds, {
        makePublic: store.current.wasPrivate && !isPrivate,
        tripTimeZone: store.current.timeZone,
        viewerTimeZone: viewerTimeZone() || undefined,
        before: store.current.opened ?? undefined,
      })
      const client = createClient()
      await saveTrip(client, user.id, source.id, changes)
      setEdited(false)
      // Story 89: back to the plan at its own /p/ address, never /event/.
      const { data: saved } = await client.from("itineraries").select("id, slug").eq("id", source.id).maybeSingle()
      router.push(saved?.slug ? tripPath(saved) : `/event/${source.id}`)
    } catch (e) {
      setEditError(
        e instanceof Error && e.message === "photo"
          ? "your cover photo didn’t upload. try again, or remove it and save."
          : honestFailureText(),
      )
      setSavingEdits(false)
    }
  }, [draft, user, source, savingEdits, isPrivate, router])

  // Back from making an account: finish the send that was started.
  useEffect(() => {
    if (!sendOnArrival || autoSent.current || authLoading || !user || !draft) return
    autoSent.current = true
    send()
  }, [sendOnArrival, authLoading, user, draft, send])

  const pickCover = useCallback(
    async (file: File | undefined) => {
      if (!file) return
      setCoverError("")
      if (!file.type.startsWith("image/")) {
        setCoverError("that isn’t a photo. pick a jpg or png.")
        return
      }
      try {
        const small = await compressImage(file, 1600, 1600, 0.8)
        update({ cover: await readAsDataUrl(small) })
      } catch {
        setCoverError("that photo didn’t open. try another.")
      }
    },
    [update],
  )

  const loading = !draft
  const isTrip = (draft?.kind ?? kindParam) === "trip"
  const noun = isTrip ? "trip" : "event"
  const editing = source.mode === "trip"
  // A draft with a row of its own is never lost by closing; a guest's plan and unsaved edits are.
  const unsaved = edited && (editing || !user || saveState !== "saved")
  const stepLabel = editing ? "editing" : "step 3 of 3"
  const saveLabel = !editing && user ? saveStateText(saveState) : ""
  const backHref = editing ? `/event/${source.id}` : opening ? "/" : pickHref(draft?.kind ?? kindParam)
  const backLabel = editing ? `back to your ${noun}` : opening ? "home" : "starters"
  const days = draft?.days ?? []
  const blocked = loading ? "hang on, almost there." : blockedText(draft)

  // Story 63: on a public plan, exact addresses are for the people on it unless the owner says otherwise.
  const listed = !!draft && !isPrivate && draft.visibility === "public"
  const hidesAddresses = listed && draft.showAddresses !== true
  // Story 103: under every address and note, who sees it.
  const addressLine = detailLine("address", { listed, shownToEveryone: draft?.showAddresses === true })
  const noteLine = detailLine("note", { listed, shownToEveryone: draft?.showNotes === true })

  const stopList = (day: PlanDay, dayIndex: number) => (
    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
      {day.stops.map((stop, index) => (
        <StopRow
          key={stop.id}
          stop={stop}
          number={index + 1}
          label={isTrip ? `day ${dayIndex + 1} stop ${index + 1}` : `stop ${index + 1}`}
          open={openStop === stop.id}
          first={index === 0}
          last={index === day.stops.length - 1}
          dayDate={dayDateIso(draft!, dayIndex)}
          days={isTrip ? days : null}
          dayId={day.id}
          onToggle={() => setOpenStop(openStop === stop.id ? null : stop.id)}
          onEdit={(patch) => update({ days: editStop(days, stop.id, patch) })}
          onEnter={() => {
            const next = stopAfterEnter(days, stop.id)
            focusStop.current = next.focusId
            if (next.days !== days) update({ days: next.days })
            else if (next.focusId) document.getElementById(`stop-name-${next.focusId}`)?.focus()
          }}
          onShift={(by) => update({ days: shiftStop(days, stop.id, by) })}
          onDelete={() => update({ days: deleteStop(days, stop.id) })}
          onMove={(dayId, dayNumber) => update({ days: moveStopToDay(days, stop.id, dayId) }, movedText(stop, dayNumber))}
          hidesAddresses={hidesAddresses}
          addressLine={addressLine}
          noteLine={noteLine}
        />
      ))}
    </ol>
  )

  const addStopTo = (day: PlanDay) => {
    const added = addStop(days, day.id)
    focusStop.current = added.stopId
    update({ days: added.days })
  }

  const addStopButton = (day: PlanDay, dayIndex: number) => (
    <button
      type="button"
      aria-label={isTrip ? `add a stop to day ${dayIndex + 1}` : undefined}
      onClick={() => addStopTo(day)}
      className={`flex h-12 w-full items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--brand-field)] bg-white text-[15px] font-semibold text-brand-ink ${FOCUS}`}
    >
      <Icon width={2.5}>{PLUS}</Icon>
      add a stop
    </button>
  )

  const emptyDay = (day: PlanDay, dayIndex: number) => {
    const only = days.length === 1
    return (
      <div className="flex flex-col items-center gap-1.5 rounded-[18px] border-[1.5px] border-dashed border-[var(--brand-field)] bg-white px-4 py-5 text-center">
        <p className="font-display text-lg font-bold leading-6">{only ? "no stops yet" : `nothing on day ${dayIndex + 1} yet`}</p>
        <p className="mb-2 text-sm leading-5 text-brand-muted">
          {only ? `add the first one, like “${isTrip ? "check in" : "dinner"}”.` : "add a stop, or drop the day."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" aria-label={isTrip ? `add a stop to day ${dayIndex + 1}` : undefined} data-missing="stops" onClick={() => addStopTo(day)} className={OUTLINE_PILL}>
            <Icon width={2.5}>{PLUS}</Icon>
            add a stop
          </button>
          {canRemoveDay(days, day.id) && (
            <button
              type="button"
              aria-label={`remove day ${dayIndex + 1}`}
              onClick={() => update({ days: removeDay(days, day.id), end: "" })}
              className={`flex h-12 items-center justify-center gap-1.5 border-0 bg-transparent px-4 text-[15px] font-semibold text-brand-ink underline underline-offset-[3px] ${FOCUS}`}
            >
              <Icon size={15} width={2.5}>
                {CROSS}
              </Icon>
              remove day
            </button>
          )}
        </div>
      </div>
    )
  }

  const sendBlock = editing ? (
    <>
      <button
        type="button"
        disabled={Boolean(blocked) || savingEdits}
        onClick={saveEdits}
        className={`flex h-[60px] w-full items-center justify-center gap-2.5 rounded-full border-0 font-display text-xl font-bold text-brand-ink disabled:cursor-default md:h-16 ${FOCUS} ${
          blocked ? "bg-[var(--brand-disabled)] opacity-40" : "bg-brand hover:brightness-95"
        }`}
      >
        {savingEdits ? (
          <>
            <Spinner size={20} />
            saving…
          </>
        ) : (
          <>
            <Icon size={20} width={3}>
              {CHECK}
            </Icon>
            save changes
          </>
        )}
      </button>
      {editError ? (
        <p role="alert" className="text-center text-[13px] font-semibold leading-[18px]">
          {editError}
        </p>
      ) : (
        <p className="text-center text-[13px] leading-[18px] text-brand-muted">
          {(blocked || "").replace("to send it.", "to save it.") || "your friends see the changes as soon as you save."}
        </p>
      )}
      <section aria-labelledby="danger-zone" className="mt-5 flex flex-col gap-2.5 border-t border-brand-line pt-5">
        <h2 id="danger-zone" className="font-display text-lg font-bold leading-6">
          {DANGER_ZONE}
        </h2>
        <p className="text-[13px] leading-[18px] text-brand-muted">
          deleting removes this {draft?.kind === "trip" ? "trip" : "event"} for good, for everyone.
        </p>
        <DeleteTrip
          id={source.mode === "trip" ? source.id : ""}
          title={draft?.title ?? ""}
          kind={draft?.kind === "trip" ? "trip" : "event"}
          className="w-full"
          onDeleted={() => {
            leaveFlash()
            router.push("/")
          }}
        />
      </section>
    </>
  ) : blocked ? (
    <>
      <button type="button" disabled className="h-[60px] w-full rounded-full border-0 bg-[var(--brand-disabled)] font-display text-xl font-bold text-brand-ink opacity-40 md:h-16">
        add people
      </button>
      <button type="button" disabled className="h-14 w-full rounded-full border-2 border-brand-ink bg-white font-display text-lg font-bold text-brand-ink opacity-40">
        just save it
      </button>
      <p className="text-center text-[13px] leading-[18px] text-brand-muted">{blocked}</p>
    </>
  ) : asking && !user && draft ? (
    <SendGate
      draft={draft}
      then={sendMode === "open" ? "open" : null}
      backPath={`/start/plan?type=${draft.kind}&send=1${sendMode === "open" ? "&then=open" : ""}`}
      onClose={() => setAsking(false)}
    />
  ) : (
    <>
      <button
        type="button"
        data-missing="people"
        onClick={() => {
          afterSend.current = "share"
          setSendMode("share")
          send()
        }}
        className={`bg-brand flex h-[60px] w-full items-center justify-center gap-2.5 rounded-full border-0 font-display text-xl font-bold text-brand-ink hover:brightness-95 md:h-16 ${FOCUS}`}
      >
        <Icon size={20} width={2.5}>
          <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
        </Icon>
        add people
      </button>
      <button
        type="button"
        onClick={() => {
          afterSend.current = "open"
          setSendMode("open")
          send()
        }}
        className={`flex h-14 w-full items-center justify-center rounded-full border-2 border-brand-ink bg-white font-display text-lg font-bold text-brand-ink hover:bg-brand-tint ${FOCUS}`}
      >
        just save it
      </button>
      <p className="text-center text-[13px] leading-[18px] text-brand-muted">
        you get one link to drop in the group chat.
        {!authLoading && !user && " we’ll ask for your email, nothing else."}
      </p>
    </>
  )

  if (missing) {
    return (
      <div className="brand-page flex min-h-screen flex-col px-5 pb-10 pt-3 md:px-[5%] md:pt-6">
        <div className="mx-auto flex w-full max-w-[1120px] min-h-[44px] items-center">
          <Wordmark />
        </div>
        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center gap-3 py-10">
          <h1 className="font-display text-[32px] font-bold leading-[37px] tracking-[-0.02em]">we could not open this one</h1>
          <p className="text-[15px] leading-[22px] text-brand-muted">it may have been deleted, or it belongs to another account.</p>
          <Link href={START_HREF} className={`bg-brand mt-3 flex h-14 items-center justify-center rounded-full font-display text-lg font-bold text-brand-ink no-underline ${FOCUS}`}>
            start something new
          </Link>
        </main>
      </div>
    )
  }

  if (phase === "sent" && sent && ownName.status === "checking") {
    // Not shown until we know they have a name.
    return <LinkReady state="sending" card={sent} />
  }
  if (phase === "sent" && sent && ownName.status === "needed") {
    // Story 70: no plan is shared without a name. Asked before the link is shown.
    return (
      <div className="brand-page flex min-h-screen flex-col px-5 pb-10 pt-3 md:px-[5%] md:pt-6">
        <div className="mx-auto flex w-full max-w-[1120px] min-h-[44px] items-center">
          <Wordmark />
        </div>
        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center gap-3 py-10">
          <NameStep onSave={ownName.save} />
        </main>
      </div>
    )
  }
  if (phase === "sent" && sent) {
    return <LinkReady state="ready" card={sent} url={sent.url} id={sent.id} onShared={() => {
          // One share per link made, however many times it is copied.
          if (shareLogged.current) return
          shareLogged.current = true
          logGrowthEvent("share_tapped", sent.id)
        }} onVisibilityChange={user ? async (next) => {
          // Story 62: the setting shown on the ready screen, switched in one tap.
          const { error } = await createClient()
            .from("itineraries")
            .update({ show_on_discover: next === "public", updated_at: new Date().toISOString() })
            .eq("id", sent.id)
            .eq("user_id", user.id)
          if (error) throw error
          const changed = { ...sent, visibility: next }
          saveSent(changed)
          setSent(changed)
        } : undefined} />
  }
  if (draft && phase === "sending" && sendMode === "open") {
    return (
      <div className="brand-page flex min-h-screen items-center justify-center px-5">
        <p role="status" className="flex items-center gap-3 font-display text-xl font-bold">
          <Spinner />
          saving your {draft.kind === "trip" ? "trip" : "event"}…
        </p>
      </div>
    )
  }

  if (draft && (phase === "sending" || phase === "failed")) {
    return (
      <LinkReady
        state={phase === "sending" ? "sending" : "failed"}
        card={shareCard(draft)}
        failure={failure}
        onRetry={send}
        onBack={() => setPhase("idle")}
      />
    )
  }

  return (
    <div className="brand-page min-h-screen md:px-[5%] md:pb-10 md:pt-6">
      <div className="mx-auto flex max-w-[1120px] flex-col md:gap-4">
        <div className="hidden min-h-[44px] flex-wrap items-center justify-between gap-2 md:flex">
          <Wordmark />
          <span className="flex items-center gap-2">
            {saveLabel && (
              <span role="status" className="text-sm font-semibold text-brand-ink">
                {saveLabel}
              </span>
            )}
            <span className="text-sm font-semibold text-brand-muted">{stepLabel}</span>
            <StartClose hasUnsavedChanges={unsaved} editing={editing} />
          </span>
        </div>
        <div className="flex items-center justify-between px-5 pt-3 md:px-0 md:pt-0">
          <BackLink href={backHref}>{backLabel}</BackLink>
          <span className="flex items-center gap-1 md:hidden">
            {saveLabel && (
              <span role="status" className="text-[13px] font-semibold text-brand-ink">
                {saveLabel}
              </span>
            )}
            <span className="text-[13px] font-semibold text-brand-muted">{stepLabel}</span>
            <StartClose hasUnsavedChanges={unsaved} editing={editing} />
          </span>
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap md:items-start md:gap-8">
          <div className="flex min-w-0 flex-col md:flex-[999_1_560px] md:gap-5">
            {!draft ? (
              <Skeleton label={opening ? "opening it up…" : "loading your starter…"} />
            ) : (
              <>
                <div className="bg-brand-soft mx-5 mt-2 flex flex-col overflow-hidden rounded-3xl md:mx-0 md:mt-0 md:rounded-[28px]">
                  {isTrip && draft.cover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={draft.cover} alt="your cover photo" className="h-[120px] w-full object-cover md:h-[180px]" />
                  )}
                  <div className="flex flex-col gap-1.5 p-[18px] md:px-6 md:py-[22px]">
                    <label htmlFor="plan-title" className="text-[13px] font-semibold leading-[18px] md:text-sm md:leading-5">
                      title
                    </label>
                    <input
                      id="plan-title"
                      type="text"
                      value={draft.title}
                      maxLength={120}
                      onChange={(e) => update({ title: e.target.value })}
                      className={`h-11 w-full rounded-none border-0 border-b-2 border-brand-ink bg-transparent p-0 font-display text-[26px] font-bold tracking-[-0.01em] text-brand-ink md:h-14 md:text-[38px] md:tracking-[-0.02em] ${FOCUS}`}
                    />
                    {isTrip && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <input
                          ref={coverInput}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          className="sr-only"
                          tabIndex={-1}
                          aria-hidden="true"
                          onChange={(e) => {
                            pickCover(e.target.files?.[0])
                            e.target.value = ""
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => coverInput.current?.click()}
                          className={`flex h-11 items-center gap-1.5 rounded-[14px] border-[1.5px] border-brand-ink bg-transparent px-3.5 text-sm font-semibold text-brand-ink ${draft.cover ? "border-solid" : "border-dashed"} ${FOCUS}`}
                        >
                          <Icon>
                            <rect x="3.5" y="5" width="17" height="14" rx="3" />
                            <circle cx="9" cy="10" r="1.5" />
                            <path d="M4.5 17l5-4 4 3 3-2 3.5 2.5" />
                          </Icon>
                          {draft.cover ? "change photo" : "add a cover photo"}
                        </button>
                        {draft.cover ? (
                          <button
                            type="button"
                            onClick={() => update({ cover: "" })}
                            className={`flex h-11 items-center gap-1.5 border-0 bg-transparent px-2.5 text-sm font-semibold text-brand-ink underline underline-offset-[3px] ${FOCUS}`}
                          >
                            <Icon size={15} width={2.5}>
                              {CROSS}
                            </Icon>
                            remove photo
                          </button>
                        ) : (
                          <span className="text-[13px] leading-[18px] text-brand-muted">optional</span>
                        )}
                        {coverError && (
                          <p role="alert" className="w-full text-[13px] font-semibold leading-[18px]">
                            {coverError}
                          </p>
                        )}
                      </div>
                    )}
                    {/* Story 87: a made plan can have up to 3 cover photos; they're added and ordered on the cover page. */}
                    {editing && (
                      <div data-more-photos className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        {edited ? (
                          <span className="text-[13px] leading-[18px] text-brand-muted">{COVER_COPY.editorSaveFirst}</span>
                        ) : (
                          <Link
                            href={coverHref(source.mode === "trip" ? source.id : "")}
                            className={`flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline underline-offset-[3px] ${FOCUS}`}
                          >
                            {COVER_COPY.editorLink}
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-3 px-5 pt-[18px] md:px-0 md:pt-0">
                  {isTrip ? (
                    <>
                      <div className="flex flex-wrap gap-3 md:gap-4">
                        <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
                          <label htmlFor="plan-date" className={FIELD_LABEL}>
                            <Icon>{CALENDAR}</Icon>
                            start date
                          </label>
                          <PickerField id="plan-date" type="date" placeholder="add a date" value={draft.date} onChange={(date) => update(changeStartDate(draft, date))} className="brand-field" />
                        </div>
                        <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
                          <label htmlFor="plan-end" className={FIELD_LABEL}>
                            <Icon>{CALENDAR}</Icon>
                            end date
                          </label>
                          <PickerField
                            id="plan-end"
                            type="date"
                            placeholder="add a date"
                            value={endFieldValue(draft)}
                            onChange={(end) => update(changeEndDate(draft, end))}
                            className="brand-field"
                          />
                        </div>
                      </div>
                      {dateProblem(draft) && (
                        <p role="status" className="rounded-xl bg-brand-tint px-3.5 py-2.5 text-sm font-semibold leading-5">
                          {dateProblem(draft)}
                        </p>
                      )}
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="plan-place" className={FIELD_LABEL}>
                          <Icon>{PIN}</Icon>
                          place
                        </label>
                        <input id="plan-place" type="text" placeholder="add a place" value={draft.place} maxLength={120} onChange={(e) => update({ place: e.target.value })} className="brand-field" />
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:gap-4">
                      <div className="flex flex-col gap-1.5 md:flex-[1_1_220px]">
                        <label htmlFor="plan-date" className={FIELD_LABEL}>
                          <Icon>{CALENDAR}</Icon>
                          date
                        </label>
                        <PickerField id="plan-date" type="date" placeholder="add a date" value={draft.date} onChange={(date) => update({ date })} className="brand-field" />
                      </div>
                      <div className="flex flex-col gap-1.5 md:flex-[1_1_220px]">
                        <label htmlFor="plan-place" className={FIELD_LABEL}>
                          <Icon>{PIN}</Icon>
                          place
                        </label>
                        <input id="plan-place" type="text" placeholder="add a place" value={draft.place} maxLength={120} onChange={(e) => update({ place: e.target.value })} className="brand-field" />
                      </div>
                    </div>
                  )}
                </div>

                <div className="mx-5 mb-3 mt-6 flex items-baseline justify-between md:mx-0 md:mb-0 md:mt-2">
                  <h2 className="font-display text-[22px] font-bold leading-7 md:text-[26px] md:leading-8">the {noun}</h2>
                  <span className="text-[13px] font-semibold text-brand-muted md:text-sm">{countLine(draft)}</span>
                </div>

                <div className="flex flex-col gap-3.5 px-5 md:px-0">
                  {message && (
                    <p role="status" className="rounded-xl bg-brand-tint px-3.5 py-2.5 text-sm font-semibold leading-5">
                      {message}
                    </p>
                  )}
                  {isTrip ? (
                    <>
                      <div className="flex flex-col gap-6">
                        {days.map((day, dayIndex) => (
                          <section key={day.id} aria-label={`day ${dayIndex + 1}`} className="flex min-w-0 flex-col gap-2.5">
                            <div className="flex min-h-[32px] items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <h3 className="h-7 rounded-full bg-brand-ink px-3 font-display text-[15px] font-bold leading-7 text-white">day {dayIndex + 1}</h3>
                                <span className="text-[13px] font-semibold text-brand-muted">{dayDateText(dayDateIso(draft, dayIndex))}</span>
                              </div>
                              <span className="text-[13px] font-semibold text-brand-muted">{stopCountText(day.stops.length)}</span>
                            </div>
                            {day.stops.length === 0 ? (
                              emptyDay(day, dayIndex)
                            ) : (
                              <>
                                {stopList(day, dayIndex)}
                                {addStopButton(day, dayIndex)}
                              </>
                            )}
                          </section>
                        ))}
                      </div>
                      <div className="flex">
                        <button
                          type="button"
                          onClick={() => update({ days: addDay(days), end: "" })}
                          className={`${OUTLINE_PILL} w-full md:w-auto`}
                        >
                          <Icon width={2.5}>{PLUS}</Icon>
                          add a day
                        </button>
                      </div>
                    </>
                  ) : days[0].stops.length === 0 ? (
                    emptyDay(days[0], 0)
                  ) : (
                    <>
                      {stopList(days[0], 0)}
                      {addStopButton(days[0], 0)}
                    </>
                  )}
                  <SuggestedStops draft={draft} planId={source.mode === "trip" ? source.id : null} onAdd={(next) => update({ days: next })} />
                </div>
              </>
            )}
          </div>

          {/* Phone: "who can see it" and the send button under the plan. Desktop: the "ready when you are" panel beside it. */}
          <aside className="flex flex-col md:flex-[1_1_300px] md:gap-3 md:rounded-[28px] md:border-2 md:border-brand-ink md:p-6">
            {draft && (
              <>
                <div className="hidden md:block">
                  <p className="font-display text-[22px] font-bold leading-7">ready when you are</p>
                  <p className="mt-3 text-[15px] leading-[22px] text-brand-muted">{isPrivate ? `${countLine(draft)} · not shared yet` : readySummary(draft)}</p>
                </div>
                <div className="px-5 pt-7 md:px-0 md:pt-0">
                  <WhoCanSeeIt
                    value={isPrivate ? null : draft.visibility}
                    onChange={(visibility) => {
                      visibilityPicked.current = true
                      setIsPrivate(false)
                      update({ visibility })
                    }}
                  />
                  {!isPrivate && draft.visibility === "public" && (
                    <div className="mt-3">
                      <AddressesSwitch on={draft.showAddresses === true} onChange={(on) => update({ showAddresses: on })} />
                      <div className="mt-3">
                        <NotesSwitch on={draft.showNotes === true} onChange={(on) => update({ showNotes: on })} />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
            <div className="mt-6 flex flex-col gap-2.5 border-t border-brand-line px-5 pb-6 pt-[18px] md:mt-1 md:gap-3 md:border-0 md:p-0">
              {sendBlock}
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
