"use client"

import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import type { TripPhoto } from "@/lib/trip-extras"
import { photoAlt, viewerCount, type PhotoDayOption } from "@/lib/trip-photos"
import { editPhoto } from "@/lib/trip-extras-data"

const ROUND =
  "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-white bg-black/60 text-white transition hover:bg-black/80 disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
const LIGHT_PILL =
  "inline-flex min-h-[44px] items-center justify-center rounded-full border-2 border-white px-4 text-sm font-semibold text-white transition hover:bg-white/10 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
const DARK_FIELD =
  "w-full min-w-0 rounded-2xl border-2 border-white bg-black px-4 py-2.5 text-base text-white placeholder:text-white/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"

/** How far a finger has to move sideways before it counts as a swipe. */
const SWIPE_PX = 50

/**
 * Story 64: the full-screen photo viewer. Swipe left and right on touch,
 * arrow keys and on-screen buttons on desktop, "3 of 12", close with the
 * labelled button or escape. Whoever added a photo, and the owner, can change
 * its caption and day here.
 */
export function PhotoViewer({
  photos,
  index,
  onIndex,
  onClose,
  days,
  onSaved,
}: {
  photos: TripPhoto[]
  /** The photo on screen, or null when the viewer is closed. */
  index: number | null
  onIndex: (index: number) => void
  onClose: () => void
  /** The trip's days to file under. Empty for an event. */
  days: PhotoDayOption[]
  onSaved: () => Promise<void>
}) {
  const open = index !== null && photos.length > 0
  const at = open ? Math.min(Math.max(index, 0), photos.length - 1) : 0
  const photo = open ? photos[at] : null
  const start = useRef<{ x: number; y: number } | null>(null)
  // The caption form belongs to one photo: moving on closes it.
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = !!photo && editingId === photo.id
  const setEditing = (on: boolean) => setEditingId(on && photo ? photo.id : null)

  const go = (step: number) => {
    const next = at + step
    if (next >= 0 && next < photos.length) onIndex(next)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (editing) return
    if (e.key === "ArrowRight") {
      e.preventDefault()
      go(1)
    } else if (e.key === "ArrowLeft") {
      e.preventDefault()
      go(-1)
    }
  }

  const onPointerDown = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: PointerEvent) => {
    const from = start.current
    start.current = null
    if (!from) return
    const dx = e.clientX - from.x
    const dy = e.clientY - from.y
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1)
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black" />
        <DialogPrimitive.Content
          onKeyDown={onKeyDown}
          aria-describedby={undefined}
          className="fixed inset-0 z-[60] flex flex-col bg-black text-white outline-none"
        >
          <DialogPrimitive.Title className="sr-only">photos</DialogPrimitive.Title>
          {photo && (
            <>
              <div className="flex shrink-0 items-center justify-between gap-3 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
                <p aria-live="polite" className="text-sm font-semibold">
                  {viewerCount(at, photos.length)}
                </p>
                <DialogPrimitive.Close aria-label="close photos" className={ROUND}>
                  <X className="h-5 w-5" aria-hidden="true" />
                </DialogPrimitive.Close>
              </div>

              <div
                className="relative flex min-h-0 flex-1 touch-pan-y select-none items-center justify-center"
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerCancel={() => (start.current = null)}
              >
                <img
                  key={photo.id}
                  src={photo.url}
                  alt={photoAlt(photo)}
                  draggable={false}
                  className="max-h-full max-w-full object-contain"
                />
                <button
                  type="button"
                  aria-label="previous photo"
                  disabled={at === 0}
                  onClick={() => go(-1)}
                  className={`${ROUND} absolute left-2 top-1/2 -translate-y-1/2`}
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="next photo"
                  disabled={at === photos.length - 1}
                  onClick={() => go(1)}
                  className={`${ROUND} absolute right-2 top-1/2 -translate-y-1/2`}
                >
                  <ChevronRight className="h-6 w-6" aria-hidden="true" />
                </button>
              </div>

              <div className="max-h-[40vh] shrink-0 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
                {editing ? (
                  <CaptionForm photo={photo} days={days} onDone={() => setEditing(false)} onSaved={onSaved} />
                ) : (
                  <div className="flex flex-col items-start gap-1">
                    {photo.caption && <p className="as-typed break-words text-base leading-6">{photo.caption}</p>}
                    <p className="as-typed text-[13px] leading-[18px] text-white/75">
                      {[`added by ${photo.by}`, days.find((d) => d.day === photo.day)?.label].filter(Boolean).join(" · ")}
                    </p>
                    {photo.canEdit && (
                      <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="inline-flex min-h-[44px] items-center text-sm font-semibold underline underline-offset-[3px]"
                      >
                        {photo.caption ? "edit caption" : "add a caption"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function CaptionForm({
  photo,
  days,
  onDone,
  onSaved,
}: {
  photo: TripPhoto
  days: PhotoDayOption[]
  onDone: () => void
  onSaved: () => Promise<void>
}) {
  const captionId = useId()
  const dayId = useId()
  const [caption, setCaption] = useState(photo.caption ?? "")
  const [day, setDay] = useState(photo.day ? String(photo.day) : "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      await editPhoto(photo.id, caption, day ? Number(day) : null)
      await onSaved()
      onDone()
    } catch {
      setError("that didn’t save. try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-2.5">
      <label htmlFor={captionId} className="text-sm font-semibold">
        caption
      </label>
      <textarea
        id={captionId}
        value={caption}
        maxLength={300}
        rows={2}
        autoFocus
        onChange={(e) => setCaption(e.target.value)}
        placeholder="what’s happening here?"
        className={DARK_FIELD}
      />
      {days.length > 0 && (
        <>
          <label htmlFor={dayId} className="text-sm font-semibold">
            day
          </label>
          <select id={dayId} value={day} onChange={(e) => setDay(e.target.value)} className={`${DARK_FIELD} min-h-[48px]`}>
            <option value="">no day</option>
            {days.map((d) => (
              <option key={d.day} value={String(d.day)}>
                {d.label}
              </option>
            ))}
          </select>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={`${LIGHT_PILL} bg-white !text-black hover:bg-white/90`}>
          {busy ? "saving…" : "save"}
        </button>
        <button type="button" disabled={busy} onClick={onDone} className={LIGHT_PILL}>
          cancel
        </button>
      </div>
    </form>
  )
}
