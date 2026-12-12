"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CARD_RATIO, CARD_WIDTHS, MAX_IMAGE_BYTES } from "@/lib/homepage"
import { moveItem } from "@/lib/cover-media"

interface Plan {
  id: string
  title: string | null
  slug: string | null
  location: string | null
  cover_url: string | null
  problems: string[]
  card_url?: string | null
  card_url_2x?: string | null
  card_source?: string | null
  card_width?: number | null
  card_height?: number | null
}

/**
 * Story 98: "featured on homepage". Sid picks up to three public plans and
 * their order. A plan can be featured only if it is public, upcoming or
 * undated, has a place, 3+ stops and a cover photo; the database checks that
 * on save and again every time the homepage loads.
 */
export default function AdminHomepagePage() {
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [link, setLink] = useState("")
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    fetch("/api/admin/homepage-featured")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "couldn't load the list")
        setPlans(data.plans ?? [])
      })
      .catch((e: Error) => {
        setError(e.message)
        setPlans([])
      })
  }, [])

  async function add() {
    setError("")
    setNotice("")
    if ((plans?.length ?? 0) >= 3) return setError("the homepage shows 3 at most. take one off first.")
    setBusy("add")
    try {
      const res = await fetch(`/api/admin/homepage-featured?plan=${encodeURIComponent(link)}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "couldn't find that plan")
      const plan: Plan = data.plan
      if (plans?.some((p) => p.id === plan.id)) throw new Error("that plan is already in the list")
      if (plan.problems.length > 0) throw new Error(`can't feature "${plan.title}": ${plan.problems.join(", ")}`)
      setPlans([...(plans ?? []), { ...plan, ...(await homepageCopies(plan)) }])
      setLink("")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy("")
    }
  }

  async function save() {
    setError("")
    setNotice("")
    setBusy("save")
    try {
      const res = await fetch("/api/admin/homepage-featured", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plans: plans ?? [] }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "that didn't save")
      setNotice("saved. it's on the homepage now.")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy("")
    }
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link href="/admin" className="text-sm text-muted-foreground underline">
        back to admin
      </Link>
      <h1 className="mt-3 text-2xl font-bold lowercase">featured on homepage</h1>
      <p className="mt-2 text-muted-foreground">
        up to 3 plans, shown in this order. each must be public, upcoming or undated, have a place, at least 3 stops and a
        cover photo. if one stops passing, it drops off the homepage by itself. with none, the homepage shows no featured trips.
      </p>

      <ol className="mt-6 space-y-3">
        {plans === null && <li className="text-muted-foreground">loading…</li>}
        {plans?.length === 0 && <li className="text-muted-foreground">nothing featured yet.</li>}
        {plans?.map((plan, i) => (
          <li key={plan.id} className="flex items-center gap-3 rounded-xl border p-3">
            <span className="w-5 text-center font-bold">{i + 1}</span>
            {plan.card_url || plan.cover_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={plan.card_url || plan.cover_url || ""} alt="" width={48} height={60} className="h-15 w-12 rounded object-cover" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{plan.title}</p>
              <p className="truncate text-sm text-muted-foreground">{plan.location}</p>
              {plan.problems.length > 0 && (
                <p className="text-sm text-destructive">not on the homepage: {plan.problems.join(", ")}</p>
              )}
            </div>
            <Button variant="ghost" size="icon" aria-label={`move ${plan.title} up`} disabled={i === 0} onClick={() => setPlans(moveItem(plans, i, -1))}>
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`move ${plan.title} down`}
              disabled={i === plans.length - 1}
              onClick={() => setPlans(moveItem(plans, i, 1))}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`take ${plan.title} off`} onClick={() => setPlans(plans.filter((p) => p.id !== plan.id))}>
              <X className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ol>

      <div className="mt-6 flex gap-2">
        <label htmlFor="feature-link" className="sr-only">
          a plan&apos;s link or id
        </label>
        <Input
          id="feature-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="paste a plan's link, like tinerary.com/p/…"
          onKeyDown={(e) => e.key === "Enter" && link.trim() && add()}
        />
        <Button onClick={add} disabled={!link.trim() || busy !== ""}>
          {busy === "add" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          add
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-green-700">
          {notice}
        </p>
      )}

      <Button className="mt-6" onClick={save} disabled={plans === null || busy !== ""}>
        {busy === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        save
      </Button>
    </div>
  )
}

/**
 * Homepage-sized copies of a plan's first cover photo: 4:5, 480 and 960
 * wide, each under 300 KB, so the homepage never sends a 2000px original.
 * If they can't be made, the homepage uses the cover itself.
 */
async function homepageCopies(plan: Plan): Promise<Partial<Plan>> {
  if (!plan.cover_url) return {}
  try {
    const blob = await (await fetch(plan.cover_url, { mode: "cors" })).blob()
    const bitmap = await createImageBitmap(blob)
    const out: Partial<Plan> = { card_source: plan.cover_url }
    for (const width of CARD_WIDTHS) {
      const jpeg = await cropToCard(bitmap, width)
      const form = new FormData()
      form.set("itinerary_id", plan.id)
      form.set("width", String(width))
      form.set("file", jpeg, `home-${width}.jpg`)
      const res = await fetch("/api/admin/homepage-featured/image", { method: "POST", body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) return {}
      if (width === CARD_WIDTHS[0]) out.card_url = data.url
      else {
        out.card_url_2x = data.url
        out.card_width = width
        out.card_height = Math.round(width / CARD_RATIO)
      }
    }
    return out
  } catch {
    return {}
  }
}

async function cropToCard(bitmap: ImageBitmap, width: number): Promise<Blob> {
  const height = Math.round(width / CARD_RATIO)
  // Centre crop to 4:5.
  const scale = Math.max(width / bitmap.width, height / bitmap.height)
  const sw = width / scale
  const sh = height / scale
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, width, height)
  for (let quality = 0.85; quality >= 0.4; quality -= 0.08) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
    if (blob && blob.size <= MAX_IMAGE_BYTES) return blob
  }
  throw new Error("couldn't make a copy under 300 KB")
}
