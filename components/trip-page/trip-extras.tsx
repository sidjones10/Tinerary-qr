"use client"

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Check, Image as ImageIcon, ListChecks, Loader2, Lock, MessageSquare, Plus, ReceiptText } from "lucide-react"
import {
  SECTIONS,
  SECTION_NAME,
  openSection,
  packedLine,
  packingItemText,
  photosLine,
  sectionIsPublic,
  shownSections,
  timeAgo,
  visibilityHint,
  type ExtraSection,
  type TripComment,
  type TripExtras as Extras,
  type TripPhoto,
} from "@/lib/trip-extras"
import {
  PHOTO_MAX_BYTES,
  addComment,
  addPackingItem,
  addPhotos,
  editComment,
  fetchTripExtras,
  removeExtra,
  switchSection,
  tickPackingItem,
} from "@/lib/trip-extras-data"
import { preparePhoto, type PreparedPhoto } from "@/lib/photo-upload"
import { groupPhotosByDay, photoAlt, photoDayOptions, suggestPhotoDay, type PhotoDayOption, type PhotoTripShape } from "@/lib/trip-photos"
import { PhotoViewer } from "./photo-viewer"
import { EXTRAS_DASHED, EXTRAS_ERROR, EXTRAS_FIELD, EXTRAS_FOCUS, EXTRAS_PILL } from "./extras-styles"
import { RemoveButton } from "./remove-button"
import { TripExpenses } from "./trip-expenses"

const ICONS: Record<ExtraSection, typeof ImageIcon> = {
  photos: ImageIcon,
  packing: ListChecks,
  expenses: ReceiptText,
  comments: MessageSquare,
}

function Badge({ section, onDiscover, photosPublic }: { section: ExtraSection; onDiscover: boolean; photosPublic: boolean }) {
  if (sectionIsPublic(section, onDiscover, photosPublic)) {
    return (
      <span className="inline-flex min-h-[24px] items-center rounded-full bg-brand-tint px-2.5 text-xs font-bold">
        public
      </span>
    )
  }
  return (
    <span className="inline-flex min-h-[24px] items-center gap-1 rounded-full bg-brand-ink px-2.5 text-xs font-bold text-white">
      <Lock className="h-3 w-3" aria-hidden="true" />
      group only
    </span>
  )
}

function SignInLine({ what }: { what: string }) {
  const pathname = usePathname()
  return (
    <p className="text-[13px] leading-[18px] text-brand-muted">
      <Link
        href={`/auth?redirectTo=${encodeURIComponent(pathname || "/")}`}
        className={`inline-flex min-h-[44px] items-center font-semibold text-brand-ink underline underline-offset-[3px] ${EXTRAS_FOCUS}`}
      >
        sign in
      </Link>{" "}
      to {what}.
    </p>
  )
}

/** Signed in with the link, but hasn't answered yet: they can read, not write. */
function AnswerLine({ what }: { what: string }) {
  return <p className="text-[13px] leading-[18px] text-brand-muted">say you’re in, or a maybe, to {what}.</p>
}

/** What the photos section needs to know about the plan to file photos by day. */
export type PhotoPlan = PhotoTripShape

/** "see all" on a day of the plan: which day, and a count so the same day can be asked for twice. */
export interface PhotoFocus {
  day: number
  n: number
}

interface PanelProps {
  tripId: string
  extras: Extras
  userId: string | null
  reload: () => Promise<void>
}

function Photos({ tripId, extras, userId, reload, plan, focusDay }: PanelProps & { plan: PhotoPlan; focusDay: PhotoFocus | null }) {
  const photos = extras.photos ?? []
  const inside = extras.role !== "visitor"
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const isPublic = sectionIsPublic("photos", extras.onDiscover, extras.photosPublic)
  // Story 91: group photos are for people on the plan only. The public
  // pictures are the cover photos the owner picks (story 66).
  const share = null
  const [staged, setStaged] = useState<StagedPhoto[]>([])
  const [viewing, setViewing] = useState<number | null>(null)
  const days = photoDayOptions(plan)
  const groups = groupPhotosByDay(photos, days, plan.isTrip)
  // The viewer moves through photos in the order the section shows them.
  const ordered = groups.flatMap((g) => g.photos)
  const byDay = groups.some((g) => g.day !== null)

  // "see all" on a day of the plan brings that day's photos into view.
  useEffect(() => {
    if (!focusDay) return
    const el = document.getElementById(`photos-day-${focusDay.day}`)
    el?.scrollIntoView({ block: "start" })
    el?.focus({ preventScroll: true })
  }, [focusDay])

  // Thumbnails of what was picked are let go of when the sheet closes.
  const previews = useRef<string[]>([])
  const clearStaged = () => {
    previews.current.forEach((url) => URL.revokeObjectURL(url))
    previews.current = []
    setStaged([])
  }
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const pick = async (files: FileList | null) => {
    if (!files?.length || !userId) return
    const list = [...files]
    setError("")
    if (list.some((f) => !f.type.startsWith("image/") || f.size > PHOTO_MAX_BYTES)) {
      setError("photos need to be pictures under 10 mb each.")
      if (input.current) input.current.value = ""
      return
    }
    setBusy(true)
    try {
      const ready = await Promise.all(
        list.map(async (file, i) => {
          const photo = await preparePhoto(file)
          return {
            key: `${Date.now()}-${i}`,
            name: file.name || `photo ${i + 1}`,
            preview: URL.createObjectURL(photo.blob),
            photo,
            caption: "",
            day: suggestPhotoDay(photo.takenAt, plan),
          }
        }),
      )
      previews.current = ready.map((r) => r.preview)
      setStaged(ready)
    } catch {
      setError("that photo couldn’t be read. try another.")
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }

  const upload = async () => {
    if (!userId || staged.length === 0) return
    setBusy(true)
    setError("")
    try {
      await addPhotos(
        tripId,
        userId,
        staged.map((s) => ({ photo: s.photo, caption: s.caption, day: s.day })),
      )
      clearStaged()
      await reload()
    } catch {
      setError("that didn’t upload. check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  const add = extras.canPost && userId && staged.length === 0 && (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="choose photos to add"
        onChange={(e) => void pick(e.target.files)}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={`${EXTRAS_PILL} ${photos.length > 0 ? "w-full" : ""}`}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
        {busy ? "getting photos ready…" : "add photos"}
      </button>
    </>
  )

  const sheet = staged.length > 0 && (
    <StagedSheet
      staged={staged}
      days={days}
      busy={busy}
      onChange={(key, change) => setStaged((all) => all.map((s) => (s.key === key ? { ...s, ...change } : s)))}
      onAdd={() => void upload()}
      onCancel={clearStaged}
    />
  )

  return (
    <>
      {photos.length === 0 ? (
        <div className={EXTRAS_DASHED}>
          <p className="font-display text-lg font-bold leading-6">no photos yet</p>
          <p className="text-sm leading-5 text-brand-muted">
            {extras.canPost ? "add the first one. " : ""}
            {isPublic ? "anyone who finds this can see photos." : "anyone with your link sees photos."}
          </p>
          {add && <div className="mt-1.5">{add}</div>}
          {share && <div className="mt-1.5 w-full">{share}</div>}
        </div>
      ) : (
        <>
          <p className="as-typed text-[13px] leading-[18px] text-brand-muted">{photosLine(photos)}</p>
          <section aria-label={byDay ? "photos by day" : "photos"} className="flex flex-col gap-4">
            {groups.map((g) => (
              <div key={g.day ?? "none"} className="flex flex-col gap-2">
                {g.label && (
                  <h4
                    id={g.day !== null ? `photos-day-${g.day}` : undefined}
                    tabIndex={-1}
                    className="scroll-mt-24 font-display text-base font-bold leading-6 outline-none"
                  >
                    {g.label}
                  </h4>
                )}
                <ul className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={g.label ? `${g.label} photos` : "all photos"}>
                  {g.photos.map((p) => (
                    <li key={p.id} className="flex min-w-0 flex-col gap-1">
                      <div className="relative aspect-square overflow-hidden rounded-[14px] bg-brand-tint">
                        <img src={p.url} alt={photoAlt(p)} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          aria-label={`open photo: ${photoAlt(p)}`}
                          onClick={() => setViewing(ordered.indexOf(p))}
                          className={`absolute inset-0 rounded-[14px] ${EXTRAS_FOCUS}`}
                        />
                      </div>
                      {p.caption && (
                        <p className="as-typed line-clamp-2 break-words text-[13px] leading-[18px]">{p.caption}</p>
                      )}
                      <p className="as-typed break-words text-[13px] leading-[18px] text-brand-muted">added by {p.by}</p>
                      {p.canRemove && userId && (
                        <RemoveButton
                          what={`photo from ${p.by}`}
                          onRemove={async () => {
                            await removeExtra("photo", p.id)
                            await reload()
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
          {add}
          {share}
        </>
      )}
      {sheet}
      {inside && !userId && <SignInLine what="add photos" />}
      {inside && userId && !extras.canPost && <AnswerLine what="add photos" />}
      {error && (
        <p role="alert" className={EXTRAS_ERROR}>
          {error}
        </p>
      )}
      <PhotoViewer
        photos={ordered}
        index={viewing}
        onIndex={setViewing}
        onClose={() => setViewing(null)}
        days={days}
        onSaved={reload}
      />
    </>
  )
}

interface StagedPhoto {
  key: string
  name: string
  preview: string
  photo: PreparedPhoto
  caption: string
  day: number | null
}

/** Before photos upload: a caption for each and, on a trip, the day to file it under. */
function StagedSheet({
  staged,
  days,
  busy,
  onChange,
  onAdd,
  onCancel,
}: {
  staged: StagedPhoto[]
  days: PhotoDayOption[]
  busy: boolean
  onChange: (key: string, change: Partial<Pick<StagedPhoto, "caption" | "day">>) => void
  onAdd: () => void
  onCancel: () => void
}) {
  const baseId = useId()
  return (
    <div className="flex flex-col gap-3 rounded-[18px] border-2 border-brand-ink p-3">
      <ul className="flex flex-col gap-3">
        {staged.map((s, i) => (
          <li key={s.key}>
            <fieldset aria-label={s.name} className="flex min-w-0 gap-3">
              <img src={s.preview} alt="" className="h-20 w-20 shrink-0 rounded-[12px] object-cover" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <label htmlFor={`${baseId}-c${i}`} className="text-[13px] font-semibold leading-[18px]">
                  caption
                </label>
                <input
                  id={`${baseId}-c${i}`}
                  value={s.caption}
                  maxLength={300}
                  placeholder="optional"
                  onChange={(e) => onChange(s.key, { caption: e.target.value })}
                  className={EXTRAS_FIELD}
                />
                {days.length > 0 && (
                  <>
                    <label htmlFor={`${baseId}-d${i}`} className="text-[13px] font-semibold leading-[18px]">
                      day
                    </label>
                    <select
                      id={`${baseId}-d${i}`}
                      value={s.day ? String(s.day) : ""}
                      onChange={(e) => onChange(s.key, { day: e.target.value ? Number(e.target.value) : null })}
                      className={EXTRAS_FIELD}
                    >
                      <option value="">no day</option>
                      {days.map((d) => (
                        <option key={d.day} value={String(d.day)}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </fieldset>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onAdd} className={`${EXTRAS_PILL} bg-brand`}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
          {busy ? "adding photos…" : `add ${staged.length} ${staged.length === 1 ? "photo" : "photos"}`}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={EXTRAS_PILL}>
          cancel
        </button>
      </div>
    </div>
  )
}

function Packing({ tripId, extras, userId, reload }: PanelProps) {
  const items = extras.packing ?? []
  const inside = extras.role !== "visitor"
  // The owner and co-hosts write the list; everyone with an account ticks their own.
  const canTick = !!userId && extras.canPost
  const canWrite = canTick && extras.canWritePacking
  const fieldId = useId()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Ticks answer at once and are put back if the save fails.
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const shown = items.map((i) => ({ ...i, ticked: ticks[i.id] ?? i.ticked }))

  const tick = async (id: string, on: boolean) => {
    setError("")
    setTicks((t) => ({ ...t, [id]: on }))
    try {
      await tickPackingItem(id, on)
    } catch {
      setTicks((t) => ({ ...t, [id]: !on }))
      setError("that tick didn’t save. try again.")
    }
  }

  const add = async (e: FormEvent) => {
    e.preventDefault()
    const value = name.trim()
    if (!value || busy) return
    setBusy(true)
    setError("")
    try {
      await addPackingItem(tripId, value)
      setName("")
      await reload()
    } catch {
      setError("that didn’t save. try again.")
    } finally {
      setBusy(false)
    }
  }

  const form = canWrite && (
    <form onSubmit={add} className="flex w-full flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-sm font-semibold">
        add an item
      </label>
      <div className="flex gap-2">
        <input
          id={fieldId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          placeholder="a jacket"
          className={EXTRAS_FIELD}
        />
        <button type="submit" disabled={busy || !name.trim()} className={`${EXTRAS_PILL} min-h-[48px] shrink-0`}>
          {busy ? "adding…" : "add"}
        </button>
      </div>
    </form>
  )

  return (
    <>
      {items.length === 0 ? (
        <div className={EXTRAS_DASHED}>
          <p className="font-display text-lg font-bold leading-6">nothing on the list yet</p>
          <p className="text-sm leading-5 text-brand-muted">
            {canWrite ? "add what everyone should bring." : "nothing to bring yet. check back."}
          </p>
          {form && <div className="mt-1.5 w-full">{form}</div>}
        </div>
      ) : (
        <>
          {canTick && <p className="text-[13px] leading-[18px] text-brand-muted">{packedLine(shown)}</p>}
          <ul className="flex flex-col" aria-label="packing list">
            {shown.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-x-3 border-t-[1.5px] border-brand-line last:border-b-[1.5px]"
              >
                {canTick ? (
                  <label className="flex min-h-[48px] min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-[15px] font-medium">
                    <input
                      type="checkbox"
                      checked={item.ticked}
                      onChange={(e) => void tick(item.id, e.target.checked)}
                      className={`h-5 w-5 shrink-0 accent-[color:var(--brand-ink)] ${EXTRAS_FOCUS}`}
                    />
                    <span className="as-typed min-w-0 break-words">{packingItemText(item)}</span>
                  </label>
                ) : (
                  <span className="flex min-h-[48px] items-center py-2 text-[15px] font-medium">
                    <span className="as-typed min-w-0 break-words">{packingItemText(item)}</span>
                  </span>
                )}
                {canWrite && item.canRemove && (
                  <RemoveButton
                    what={item.name}
                    onRemove={async () => {
                      await removeExtra("packing", item.id)
                      await reload()
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          {canTick && (
            <p className="text-[13px] leading-[18px] text-brand-muted">
              ticks are yours. nobody else sees what you’ve packed.
            </p>
          )}
          {form}
        </>
      )}
      {inside && !userId && <SignInLine what="tick things off" />}
      {inside && userId && !canTick && <AnswerLine what="tick things off" />}
      {error && (
        <p role="alert" className={EXTRAS_ERROR}>
          {error}
        </p>
      )}
    </>
  )
}

/** One comment. Whoever wrote it can change its words, in place. */
function CommentRow({ comment, userId, reload }: { comment: TripComment; userId: string | null; reload: () => Promise<void> }) {
  const fieldId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const value = (draft ?? "").trim()
    if (!value || busy) return
    if (value === comment.text) return setDraft(null)
    setBusy(true)
    setFailed(false)
    try {
      await editComment(comment.id, value)
      await reload()
      setDraft(null)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="as-typed flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-ink text-sm font-bold text-white"
      >
        {comment.name.charAt(0)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-5">
          <span className="as-typed font-bold">{comment.name}</span>{" "}
          <span className="text-[13px] text-brand-muted">
            {timeAgo(comment.at)}
            {comment.edited ? " · edited" : ""}
          </span>
        </p>
        {draft === null ? (
          <>
            <p className="whitespace-pre-wrap break-words text-[15px] leading-[22px] normal-case">{comment.text}</p>
            {userId && (comment.canEdit || comment.canRemove) && (
              <div className="flex flex-wrap items-center gap-x-4">
                {comment.canEdit && (
                  <button
                    type="button"
                    aria-label={`edit your comment: ${comment.text}`}
                    onClick={() => setDraft(comment.text)}
                    className={`inline-flex min-h-[44px] items-center text-[13px] font-semibold underline underline-offset-[3px] ${EXTRAS_FOCUS}`}
                  >
                    edit
                  </button>
                )}
                {comment.canRemove && (
                  <RemoveButton
                    what={`comment from ${comment.name}`}
                    onRemove={async () => {
                      await removeExtra("comment", comment.id)
                      await reload()
                    }}
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <form onSubmit={save} className="flex flex-col gap-2 pt-1">
            <label htmlFor={fieldId} className="sr-only">
              edit your comment
            </label>
            <textarea
              id={fieldId}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={1000}
              rows={2}
              autoFocus
              className={`w-full min-w-0 rounded-[18px] border-2 border-brand-ink bg-white px-4 py-2.5 text-base normal-case ${EXTRAS_FOCUS}`}
            />
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || !draft.trim()} className={EXTRAS_PILL}>
                {busy ? "saving…" : "save"}
              </button>
              <button type="button" disabled={busy} onClick={() => setDraft(null)} className={EXTRAS_PILL}>
                cancel
              </button>
            </div>
            {failed && (
              <p role="alert" className={EXTRAS_ERROR}>
                that didn’t save. try again.
              </p>
            )}
          </form>
        )}
      </div>
    </li>
  )
}

function Comments({ tripId, extras, userId, reload }: PanelProps) {
  const comments = extras.comments ?? []
  const fieldId = useId()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const value = text.trim()
    if (!value || busy) return
    setBusy(true)
    setError("")
    try {
      await addComment(tripId, value)
      setText("")
      await reload()
    } catch {
      setError("that didn’t send. try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {comments.length === 0 ? (
        <div className={EXTRAS_DASHED}>
          <p className="font-display text-lg font-bold leading-6">no comments yet</p>
          <p className="text-sm leading-5 text-brand-muted">
            say the first thing. only people who are in or a maybe can read comments.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="comments">
          {comments.map((c) => (
            <CommentRow key={c.id} comment={c} userId={userId} reload={reload} />
          ))}
        </ul>
      )}
      {userId && extras.canPost ? (
        <form onSubmit={send} className="flex flex-col gap-1.5">
          <label htmlFor={fieldId} className="text-sm font-semibold">
            add a comment
          </label>
          <div className="flex gap-2">
            <input
              id={fieldId}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              placeholder="say something"
              className={`${EXTRAS_FIELD} normal-case placeholder:lowercase`}
            />
            <button type="submit" disabled={busy || !text.trim()} className={`${EXTRAS_PILL} min-h-[48px] shrink-0`}>
              {busy ? "sending…" : "send"}
            </button>
          </div>
        </form>
      ) : userId ? (
        <AnswerLine what="comment" />
      ) : (
        <SignInLine what="comment" />
      )}
      {error && (
        <p role="alert" className={EXTRAS_ERROR}>
          {error}
        </p>
      )}
    </>
  )
}

function Picker({
  extras,
  busy,
  onToggle,
  onDone,
}: {
  extras: Extras
  busy: ExtraSection | null
  onToggle: (s: ExtraSection) => void
  onDone: () => void
}) {
  return (
    <div className="mr-1 flex flex-col gap-3 rounded-3xl border-2 border-brand-ink p-4 shadow-[4px_4px_0_var(--brand-ink)] lg:p-5">
      <h3 className="font-display text-xl font-bold leading-6">pick what to add</h3>
      <p className="text-sm leading-5 text-brand-muted">
        tap one to switch it on or off. you can change this any time. switching one off keeps what’s in it.
      </p>
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        {SECTIONS.map((s) => {
          const Icon = ICONS[s]
          const on = extras.on[s]
          return (
            <button
              key={s}
              type="button"
              role="switch"
              aria-checked={on}
              disabled={busy !== null}
              onClick={() => onToggle(s)}
              className={`flex min-h-[112px] flex-col items-start gap-0.5 rounded-[18px] border-2 border-brand-ink p-3 text-left transition disabled:opacity-70 ${on ? "bg-brand" : "bg-white hover:bg-brand-tint"} ${EXTRAS_FOCUS}`}
            >
              <Icon className="mb-1 h-5 w-5" aria-hidden="true" />
              <span className="font-display text-base font-bold leading-5">{SECTION_NAME[s]}</span>
              <span className="text-[13px] leading-[18px]">{visibilityHint(s, extras.onDiscover, extras.photosPublic)}</span>
              <span className="mt-auto pt-1 text-[13px] font-bold">{busy === s ? "saving…" : on ? "on" : "off"}</span>
            </button>
          )
        })}
      </div>
      <button type="button" onClick={onDone} className={`${EXTRAS_PILL} self-start`}>
        <Check className="h-4 w-4" aria-hidden="true" />
        done
      </button>
    </div>
  )
}

/**
 * The optional sections below the plan. The owner switches them on; one is
 * open at a time. Someone outside the group only ever gets the public ones.
 */
export function TripExtras({
  tripId,
  tripTitle,
  userId,
  refreshKey = "",
  answer = null,
  plan = { isTrip: false },
  onPhotos,
  focusPhotosDay = null,
}: {
  tripId: string
  tripTitle: string
  userId: string | null
  /** Changes when the visitor's answer does, so the group's sections appear. */
  refreshKey?: string
  /** The answer this person gave on the plan, if any. */
  answer?: string | null
  /** Trip or event, and its dates, so photos can be filed by day. */
  plan?: PhotoPlan
  /** The photos this person may see, for each day of the plan to show its first few. */
  onPhotos?: (photos: TripPhoto[]) => void
  /** "see all" on a day of the plan: open photos at that day. */
  focusPhotosDay?: PhotoFocus | null
}) {
  const [extras, setExtras] = useState<Extras | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const [picked, setPicked] = useState<ExtraSection | null>(null)
  const [picking, setPicking] = useState(false)
  const [switching, setSwitching] = useState<ExtraSection | null>(null)
  const [error, setError] = useState("")
  const headingId = useId()

  const reload = useCallback(async () => {
    setExtras(await fetchTripExtras(tripId, !!userId))
  }, [tripId, userId])

  const load = useCallback(() => {
    let cancelled = false
    reload()
      .then(() => !cancelled && setState("ready"))
      .catch(() => !cancelled && setState("failed"))
    return () => {
      cancelled = true
    }
  }, [reload])

  useEffect(() => load(), [load, refreshKey])

  useEffect(() => {
    onPhotos?.(extras?.photos ?? [])
  }, [extras, onPhotos])

  // "see all" opens the photos section.
  useEffect(() => {
    if (focusPhotosDay) {
      setPicked("photos")
      setPicking(false)
    }
  }, [focusPhotosDay])

  if (state === "loading") {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-2">
        {/* Story 105: only once the browser is loading them, never in the server HTML. */}
        {mounted && <span className="sr-only">loading the extras…</span>}
        <span aria-hidden="true" className="brand-skeleton block h-7 w-24 rounded-full" />
        <span aria-hidden="true" className="brand-skeleton block h-11 rounded-full" />
      </div>
    )
  }

  if (state === "failed") {
    return (
      <section aria-labelledby={headingId} className="flex flex-col items-start gap-2">
        <h2 id={headingId} className="font-display text-[22px] font-bold leading-7">
          extras
        </h2>
        <p role="alert" className="text-sm leading-5 text-brand-muted">
          the extras didn’t load. the plan above is fine.
        </p>
        <button
          type="button"
          className={EXTRAS_PILL}
          onClick={() => {
            setState("loading")
            load()
          }}
        >
          try again
        </button>
      </section>
    )
  }

  if (!extras) return null
  const isOwner = extras.role === "owner"
  const shown = shownSections(extras)
  if (!isOwner && shown.length === 0) return null
  const open = openSection(shown, picked)

  const toggle = async (section: ExtraSection) => {
    const on = !extras.on[section]
    setSwitching(section)
    setError("")
    try {
      await switchSection(tripId, section, on)
      await reload()
      if (on) setPicked(section)
    } catch {
      setError("that didn’t save. try again.")
    } finally {
      setSwitching(null)
    }
  }

  const panelProps: PanelProps = { tripId, extras, userId, reload }
  const panels: Record<ExtraSection, ReactNode> = {
    photos: <Photos {...panelProps} plan={plan} focusDay={focusPhotosDay} />,
    packing: <Packing {...panelProps} />,
    expenses: <TripExpenses tripId={tripId} tripTitle={tripTitle} extras={extras} answer={answer} reload={reload} />,
    comments: <Comments {...panelProps} />,
  }
  const OpenIcon = open ? ICONS[open] : null

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3.5">
      <h2 id={headingId} className="font-display text-[22px] font-bold leading-7 lg:text-[26px] lg:leading-8">
        extras
      </h2>

      <div className="flex flex-wrap gap-2">
        {shown.map((s) => {
          const Icon = ICONS[s]
          const here = s === open && !picking
          return (
            <button
              key={s}
              type="button"
              aria-pressed={here}
              onClick={() => {
                setPicked(s)
                setPicking(false)
              }}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-2 border-brand-ink px-4 text-sm font-semibold transition ${here ? "bg-brand" : "bg-white hover:bg-brand-tint"} ${EXTRAS_FOCUS}`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {SECTION_NAME[s]}
            </button>
          )
        })}
        {isOwner && (
          <button
            type="button"
            aria-expanded={picking}
            onClick={() => setPicking((p) => !p)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-2 border-dashed border-brand-ink px-4 text-sm font-semibold transition ${picking ? "bg-brand" : "bg-white hover:bg-brand-tint"} ${EXTRAS_FOCUS}`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {shown.length === 0 ? "add a section" : "add or remove"}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className={EXTRAS_ERROR}>
          {error}
        </p>
      )}

      {picking && isOwner ? (
        <Picker extras={extras} busy={switching} onToggle={(s) => void toggle(s)} onDone={() => setPicking(false)} />
      ) : open && OpenIcon ? (
        <div className="mr-1 flex flex-col gap-3 rounded-3xl border-2 border-brand-ink p-4 shadow-[4px_4px_0_var(--brand-ink)] lg:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold leading-6">
              <OpenIcon className="h-5 w-5" aria-hidden="true" />
              {SECTION_NAME[open]}
            </h3>
            <Badge section={open} onDiscover={extras.onDiscover} photosPublic={extras.photosPublic} />
          </div>
          {panels[open]}
        </div>
      ) : (
        <div className={EXTRAS_DASHED}>
          <p className="font-display text-lg font-bold leading-6">nothing extra yet</p>
          <p className="text-sm leading-5 text-brand-muted">
            add photos, a packing list, expenses or comments. they sit here, below the plan.
          </p>
        </div>
      )}
    </section>
  )
}
