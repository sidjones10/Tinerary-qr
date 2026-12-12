// Story 64: photos filed by day, the viewer's words, and the rules for making
// a picture smaller before it uploads. Pure: no browser or database here.
import type { TripPhoto } from "@/lib/trip-extras"

export const PHOTO_LONGEST_SIDE = 2000
/** Day photos shown inside the plan before "see all". */
export const DAY_STRIP_COUNT = 4

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

export interface PhotoDayOption {
  day: number
  /** "day 1 · fri", or "day 1" when the trip has no dates. */
  label: string
}

export interface PhotoTripShape {
  isTrip: boolean
  start?: string | null
  end?: string | null
  /** The day numbers the plan has stops on, for a trip with no dates. */
  planDays?: number[]
}

/** A calendar date as UTC midnight, never moved through a time zone. */
function calendarDay(value?: string | null): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "")
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null
}

const DAY_MS = 86_400_000

/** The days a photo can be filed under. Events have none. */
export function photoDayOptions(trip: PhotoTripShape): PhotoDayOption[] {
  if (!trip.isTrip) return []
  const start = calendarDay(trip.start)
  if (start === null) {
    const most = Math.max(1, ...(trip.planDays ?? []).filter((d) => Number.isInteger(d) && d > 0))
    return Array.from({ length: Math.min(most, 30) }, (_, i) => ({ day: i + 1, label: `day ${i + 1}` }))
  }
  const end = calendarDay(trip.end)
  const count = end !== null && end > start ? Math.round((end - start) / DAY_MS) + 1 : 1
  return Array.from({ length: count }, (_, i) => ({
    day: i + 1,
    label: `day ${i + 1} · ${WEEKDAYS[new Date(start + i * DAY_MS).getUTCDay()]}`,
  }))
}

/** The trip day a photo was taken on, read from its own date. Null when it can't tell. */
export function suggestPhotoDay(takenAt: string | null | undefined, trip: PhotoTripShape): number | null {
  if (!trip.isTrip || !takenAt) return null
  const taken = calendarDay(takenAt)
  const start = calendarDay(trip.start)
  if (taken === null || start === null) return null
  const day = Math.round((taken - start) / DAY_MS) + 1
  return photoDayOptions(trip).some((o) => o.day === day) ? day : null
}

export interface PhotoGroup {
  day: number | null
  /** "day 2 · sat", "no day", or "" for an event's one set. */
  label: string
  photos: TripPhoto[]
}

/** The photos section: days in order, then "no day". An event is one set. */
export function groupPhotosByDay(photos: TripPhoto[], options: PhotoDayOption[], isTrip: boolean): PhotoGroup[] {
  if (!isTrip) return photos.length ? [{ day: null, label: "", photos }] : []
  const days = [...new Set(photos.map((p) => p.day).filter((d): d is number => typeof d === "number"))].sort((a, b) => a - b)
  const groups: PhotoGroup[] = days.map((day) => ({
    day,
    label: options.find((o) => o.day === day)?.label ?? `day ${day}`,
    photos: photos.filter((p) => p.day === day),
  }))
  const loose = photos.filter((p) => typeof p.day !== "number")
  if (loose.length) groups.push({ day: null, label: days.length ? "no day" : "", photos: loose })
  return groups
}

export function viewerCount(index: number, total: number): string {
  return `${index + 1} of ${total}`
}

export function photoAlt(photo: Pick<TripPhoto, "caption" | "by">): string {
  return photo.caption?.trim() || `photo from ${photo.by}`
}

/** The size to draw a picture at so its longest side is at most 2000px. */
export function fitWithin(width: number, height: number, longest = PHOTO_LONGEST_SIDE): { width: number; height: number } {
  const side = Math.max(width, height)
  if (side <= longest) return { width, height }
  const scale = longest / side
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * When a JPEG says it was taken: EXIF DateTimeOriginal, else DateTime, as
 * "2027-02-06T21:14:00" in the camera's own clock. Null for anything else.
 */
export function readPhotoDate(buffer: ArrayBuffer): string | null {
  try {
    const v = new DataView(buffer)
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null
    let at = 2
    while (at + 4 <= v.byteLength) {
      if (v.getUint8(at) !== 0xff) return null
      const marker = v.getUint8(at + 1)
      if (marker === 0xd9 || marker === 0xda) return null
      const size = v.getUint16(at + 2)
      if (marker === 0xe1 && v.getUint32(at + 4) === 0x45786966) return exifDate(v, at + 10)
      at += 2 + size
    }
  } catch {
    // A broken header is just a photo with no date.
  }
  return null
}

function exifDate(v: DataView, tiff: number): string | null {
  const little = v.getUint16(tiff) === 0x4949
  const u16 = (o: number) => v.getUint16(tiff + o, little)
  const u32 = (o: number) => v.getUint32(tiff + o, little)
  const entries = (ifd: number) => {
    const out = new Map<number, { count: number; at: number }>()
    const n = u16(ifd)
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12
      out.set(u16(e), { count: u32(e + 4), at: e + 8 })
    }
    return out
  }
  const text = (entry?: { count: number; at: number }) => {
    if (!entry) return null
    const from = entry.count > 4 ? u32(entry.at) : entry.at
    let s = ""
    for (let i = 0; i < entry.count - 1; i++) s += String.fromCharCode(v.getUint8(tiff + from + i))
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s)
    return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null
  }
  const ifd0 = entries(u32(4))
  const exifPointer = ifd0.get(0x8769)
  const exif = exifPointer ? entries(u32(exifPointer.at)) : null
  return text(exif?.get(0x9003)) ?? text(ifd0.get(0x0132))
}
