"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { DiscoverCard } from "@/components/discover/discover-card"
import { MediaCard } from "@/components/discover/media-card"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { fetchCardsByIds } from "@/lib/discover-data"
import { tripPath } from "@/lib/trip-link"
import { cn } from "@/lib/utils"
import type { DiscoverCardData } from "@/lib/discover"
import {
  COVER_BUCKET,
  COVER_COPY,
  MAX_COVER_PHOTOS,
  coverPath,
  coverSlotLabel,
  fitWithin,
  moveItem,
} from "@/lib/cover-media"

interface Item {
  key: string
  /** What the page shows: the stored address, or a local preview of a new photo. */
  preview: string
  /** Stored already. */
  storagePath?: string
  url?: string
  /** Picked here and not uploaded yet. */
  blob?: Blob
  /** Story 87: the plan's own cover photo (from the editor), copied in when saved. */
  fromPlan?: string
  width?: number
  height?: number
}

interface Trip {
  id: string
  slug: string | null
  title: string
  kind: "trip" | "event"
  user_id: string
  is_public: boolean
  image_url: string | null
}

const PILL = "inline-flex h-11 items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-4 text-sm font-semibold hover:bg-brand-tint"

/** Story 87: the plan's own cover photo, fetched so it can be saved as cover media. */
async function fetchAsFile(url: string): Promise<File> {
  const res = await fetch(url)
  if (!res.ok) throw new Error("no image")
  const blob = await res.blob()
  return new File([blob], "cover", { type: blob.type || "image/jpeg" })
}

/** Read a picked photo and shrink it so its longest side is 2000px, as a jpg. */
async function shrink(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const size = fitWithin(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, size.width)
    canvas.height = Math.max(1, size.height)
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))
    if (!blob) throw new Error("no image")
    return { blob, width: canvas.width, height: canvas.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Story 66: the owner picks cover media for discover. Up to 3 photos, the
 * first is the cover; or none, and discover shows the plan card. These are
 * public and separate from the group photo album.
 */
export default function CoverMediaPage() {
  const { id } = useParams<{ id: string }>()
  const { user, isLoading } = useAuth()
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined)
  const [card, setCard] = useState<DiscoverCardData | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [mode, setMode] = useState<"photos" | "none">("photos")
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle")
  const [problem, setProblem] = useState("")
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isLoading || !id) return
    if (!user) return setTrip(null)
    let cancelled = false
    const supabase = createClient()
    ;(async () => {
      const { data } = await supabase.from("itineraries").select("id, slug, title, kind, user_id, is_public, image_url").eq("id", id).maybeSingle()
      if (cancelled) return
      setTrip(data ? ({ ...data, kind: data.kind === "event" ? "event" : "trip" } as Trip) : null)
      if (!data || data.user_id !== user.id) return
      const [{ data: rows }, cards] = await Promise.all([
        supabase.from("itinerary_cover_media").select("id, url, storage_path, position, width, height").eq("itinerary_id", id),
        fetchCardsByIds([id]).catch(() => []),
      ])
      if (cancelled) return
      const stored = [...(rows ?? [])].sort((a: any, b: any) => a.position - b.position)
      const plan = typeof data.image_url === "string" && /^https?:\/\//.test(data.image_url) ? data.image_url : null
      setItems(
        stored.length > 0
          ? stored.map((r: any) => ({ key: r.id, preview: r.url, url: r.url, storagePath: r.storage_path, width: r.width, height: r.height }))
          : // Story 87: the cover photo picked in the editor is photo 1 here, so the next one added is photo 2.
            plan
            ? [{ key: "plan-cover", preview: plan, fromPlan: plan }]
            : [],
      )
      setCard(cards[0] ?? null)
    })()
    return () => {
      cancelled = true
    }
  }, [id, user, isLoading])

  const kind = trip?.kind ?? "trip"
  const shown = mode === "none" ? [] : items
  const preview = useMemo<DiscoverCardData | null>(
    () => (card ? { ...card, coverMedia: shown.map((item) => ({ url: item.preview, kind: "photo" as const })) } : null),
    [card, shown],
  )

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (input.current) input.current.value = ""
    if (!file) return
    setProblem("")
    try {
      const { blob, width, height } = await shrink(file)
      setItems((list) =>
        list.length >= MAX_COVER_PHOTOS ? list : [...list, { key: crypto.randomUUID(), preview: URL.createObjectURL(blob), blob, width, height }],
      )
      setState("idle")
    } catch {
      setProblem(COVER_COPY.tooBig)
    }
  }

  const save = async () => {
    if (!trip || state === "saving") return
    setState("saving")
    setProblem("")
    const supabase = createClient()
    const bucket = supabase.storage.from(COVER_BUCKET)
    const uploaded: string[] = []
    try {
      const list = mode === "none" ? [] : items
      const payload = []
      const previews: string[] = []
      for (const item of list) {
        previews.push(item.preview)
        let { blob, width, height } = item
        if (!blob && item.fromPlan) {
          // A cover from somewhere the site can't fetch is left as the plan's cover only.
          const copied = await fetchAsFile(item.fromPlan).then(shrink).catch(() => null)
          if (!copied) {
            previews.pop()
            continue
          }
          ;({ blob, width, height } = copied)
        }
        if (blob) {
          const path = coverPath(trip.id, crypto.randomUUID(), "jpg")
          const { error } = await bucket.upload(path, blob, { contentType: "image/jpeg", upsert: false })
          if (error) throw error
          uploaded.push(path)
          payload.push({ storage_path: path, url: bucket.getPublicUrl(path).data.publicUrl, kind: "photo", width, height })
        } else {
          payload.push({ storage_path: item.storagePath, url: item.url, kind: "photo", width: item.width, height: item.height })
        }
      }
      const { data: unused, error } = await supabase.rpc("set_cover_media", { p_itinerary_id: trip.id, p_items: payload })
      if (error) throw error
      if (Array.isArray(unused) && unused.length > 0) await bucket.remove(unused as string[])
      // Story 87: one set of cover photos. The first is the plan's cover everywhere, the editor included.
      if (payload[0]?.url && payload[0].url !== trip.image_url) {
        const { error: coverError } = await supabase.from("itineraries").update({ image_url: payload[0].url }).eq("id", trip.id)
        if (!coverError) setTrip({ ...trip, image_url: payload[0].url })
      }
      setItems(
        payload.map((p, i) => ({ key: p.storage_path!, preview: previews[i], storagePath: p.storage_path, url: p.url, width: p.width, height: p.height })),
      )
      setState("saved")
    } catch {
      if (uploaded.length > 0) await bucket.remove(uploaded).catch(() => {})
      setState("failed")
      setProblem(COVER_COPY.failed)
    }
  }

  const body = () => {
    if (trip === undefined || isLoading) return <p className="text-[15px]">loading…</p>
    if (!user)
      return (
        <Link href={`/auth?redirectTo=${encodeURIComponent(`/cover/${id}`)}`} className={PILL}>
          sign in to change the cover
        </Link>
      )
    if (!trip || trip.user_id !== user.id) return <p className="text-[15px] font-semibold">{COVER_COPY.notYours}</p>

    return (
      <>
        <div role="group" aria-label="cover media" className="grid grid-cols-2 gap-2">
          {(["photos", "none"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value)
                setState("idle")
              }}
              className={cn(
                "inline-flex h-12 items-center justify-center rounded-full border-2 border-brand-ink text-[15px] font-semibold",
                mode === value ? "bg-brand" : "bg-white hover:bg-brand-tint",
              )}
            >
              {value === "photos" ? COVER_COPY.photosTab : COVER_COPY.noneTab}
            </button>
          ))}
        </div>

        <p className="text-[15px] leading-[22px] text-brand-muted">{mode === "photos" ? COVER_COPY.photosHelp : COVER_COPY.noneHelp}</p>
        <p className="inline-flex w-fit items-center rounded-full bg-brand-ink px-3 py-1 text-[13px] font-bold text-white">{COVER_COPY.publicLabel}</p>
        <p className="text-sm leading-5 text-brand-muted">{COVER_COPY.albumNote}</p>
        {!trip.is_public && <p className="text-sm font-semibold leading-5">{COVER_COPY.privateNote(kind)}</p>}

        {mode === "photos" && (
          <ol className="flex flex-col gap-3">
            {items.map((item, i) => (
              <li key={item.key} className="flex items-center gap-3 rounded-3xl border-2 border-brand-ink bg-white p-2.5">
                <span className="relative h-[88px] w-[66px] flex-none overflow-hidden rounded-2xl border-2 border-brand-ink bg-brand-tint">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.preview} alt="" className="h-full w-full object-cover" />
                  <span className="absolute left-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand-ink text-xs font-bold text-white">
                    {i + 1}
                  </span>
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="font-display text-base font-bold">{coverSlotLabel(i)}</p>
                  {item.fromPlan && <p className="text-sm leading-5 text-brand-muted">{COVER_COPY.fromPlan}</p>}
                  <div className="flex flex-wrap gap-2">
                    {i > 0 && (
                      <button type="button" className={PILL} onClick={() => setItems((l) => moveItem(l, i, -1))} aria-label={`move photo ${i + 1} up`}>
                        <ChevronUp className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                        up
                      </button>
                    )}
                    {i < items.length - 1 && (
                      <button type="button" className={PILL} onClick={() => setItems((l) => moveItem(l, i, 1))} aria-label={`move photo ${i + 1} down`}>
                        <ChevronDown className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                        down
                      </button>
                    )}
                    <button type="button" className={PILL} onClick={() => setItems((l) => l.filter((x) => x !== item))} aria-label={`remove photo ${i + 1}`}>
                      <X className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                      remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
            {items.length < MAX_COVER_PHOTOS && (
              <li>
                <label className="flex min-h-[64px] cursor-pointer items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-brand-ink bg-white font-display text-base font-bold hover:bg-brand-tint focus-within:ring-2 focus-within:ring-brand-ink">
                  <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
                  {COVER_COPY.add(items.length + 1)}
                  <input
                    ref={input}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => pick(e.target.files)}
                  />
                </label>
              </li>
            )}
          </ol>
        )}

        {preview && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl font-bold">{COVER_COPY.preview}</h2>
            <div className="mx-auto flex h-[560px] w-full max-w-[340px] flex-col">
              {preview.coverMedia?.length ? (
                <MediaCard card={preview} viewerId={user.id} near className="min-h-0 flex-1" />
              ) : (
                <DiscoverCard card={preview} viewerId={user.id} className="min-h-0 flex-1" />
              )}
            </div>
            <p className="text-sm leading-5 text-brand-muted">{COVER_COPY.backing}</p>
          </section>
        )}

        {problem && (
          <p role="alert" className="text-sm font-semibold text-primary">
            {problem}
          </p>
        )}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={state === "saving"}
            className="bg-brand flex h-14 w-full items-center justify-center rounded-full border-2 border-brand-ink font-display text-lg font-bold disabled:opacity-60"
          >
            {state === "saving" ? COVER_COPY.saving : COVER_COPY.save}
          </button>
          <p role="status" className={state === "saved" ? "text-[15px] font-semibold" : "sr-only"}>
            {state === "saved" ? COVER_COPY.saved : ""}
          </p>
          <Link href={tripPath(trip)} className="inline-flex min-h-[44px] items-center px-3 text-[15px] font-semibold underline underline-offset-2">
            {state === "saved" ? `back to the ${kind}` : COVER_COPY.skip}
          </Link>
        </div>
      </>
    )
  }

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <AppHeader />
      <div className="bg-brand rounded-b-[28px] px-5 pb-4 pt-3 md:px-[5%] md:pb-[30px] md:pt-5">
        <div className="mx-auto flex max-w-[560px] flex-col gap-1">
          <h1 className="font-display text-[28px] font-bold leading-[32px]">{COVER_COPY.title}</h1>
          <p className="text-[15px] font-semibold leading-[22px]">{COVER_COPY.sub(kind)}</p>
        </div>
      </div>
      <main className="px-5 pb-12 pt-5 md:px-[5%]">
        <div className="mx-auto flex max-w-[560px] flex-col gap-4 text-brand-ink">{body()}</div>
      </main>
    </div>
  )
}
