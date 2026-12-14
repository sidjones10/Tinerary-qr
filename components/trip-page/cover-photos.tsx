"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { groupCoverMedia, type CoverMedia, type CoverMediaRow } from "@/lib/cover-media"

/**
 * Story 93: what a visitor (someone not on the plan) sees of its photos.
 *
 * The group's own photos are for people on the plan only (story 91). The
 * public pictures are the cover photos the owner picked for discover
 * (story 66), so a visitor gets those, in the owner's order, each labelled,
 * instead of an empty or unexplained grid. Nothing shows when there are none.
 */
export async function fetchPlanCoverPhotos(tripId: string): Promise<CoverMedia[]> {
  try {
    const { data, error } = await createClient()
      .from("itinerary_cover_media")
      .select("itinerary_id, kind, url, poster_url, position, under_review")
      .eq("itinerary_id", tripId)
      .eq("under_review", false)
      .order("position", { ascending: true })
    if (error || !Array.isArray(data)) return []
    return groupCoverMedia(data as CoverMediaRow[]).get(tripId) ?? []
  } catch {
    return []
  }
}

/** Story 105: the alt text names the place: "photo 1 of 2 for oaxaca food tour, in Oaxaca, Mexico". */
export function coverAlt(i: number, count: number, title: string, place: string | null | undefined): string {
  const where = (place ?? "").trim()
  return `photo ${i + 1} of ${count} for ${title}${where ? `, in ${where}` : ""}`
}

export function CoverPhotos({ tripId, title, noun, place = null }: { tripId: string; title: string; noun: "trip" | "event"; place?: string | null }) {
  const [photos, setPhotos] = useState<CoverMedia[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPlanCoverPhotos(tripId).then((found) => !cancelled && setPhotos(found))
    return () => {
      cancelled = true
    }
  }, [tripId])

  if (!photos || photos.length === 0) return null
  const count = photos.length
  return (
    <section aria-labelledby="cover-photos-heading" data-cover-photos className="flex flex-col gap-2.5">
      <h2 id="cover-photos-heading" className="font-display text-[22px] font-bold leading-7 lg:text-[26px] lg:leading-8">
        photos
      </h2>
      <p className="text-sm leading-5 text-brand-muted">
        the photos the person who made this {noun} shares with everyone. photos from the {noun} itself stay with the people on it.
      </p>
      <ul className={`grid list-none gap-3 p-0 ${count > 1 ? "sm:grid-cols-2" : ""}`}>
        {photos.map((photo, i) => (
          <li key={`${photo.url}-${i}`} className={count === 3 && i === 0 ? "sm:col-span-2" : undefined}>
            <figure className="m-0 flex flex-col gap-1.5">
              <div className="aspect-[4/3] overflow-hidden rounded-[18px] border-2 border-brand-ink bg-brand-tint">
                <img
                  src={photo.url}
                  alt={coverAlt(i, count, title, place)}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>
              <figcaption className="text-[13px] font-semibold leading-[18px]">
                photo {i + 1} of {count}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  )
}
