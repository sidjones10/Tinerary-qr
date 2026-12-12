/**
 * Story 64: photos filed by day, a viewer that counts "3 of 12", and pictures
 * made smaller before they upload.
 */
import { describe, expect, it } from "vitest"
import {
  PHOTO_LONGEST_SIDE,
  fitWithin,
  groupPhotosByDay,
  photoAlt,
  photoDayOptions,
  readPhotoDate,
  suggestPhotoDay,
  viewerCount,
} from "@/lib/trip-photos"

const photo = (id: string, day: number | null, caption: string | null = null) => ({ id, url: `/${id}.jpg`, caption, by: "Priya", day, canRemove: false, canEdit: false })

describe("days a photo can be filed under", () => {
  it("lists every day of a dated trip with its weekday, plus nothing for no day", () => {
    expect(photoDayOptions({ isTrip: true, start: "2027-02-05", end: "2027-02-07" })).toEqual([
      { day: 1, label: "day 1 · fri" },
      { day: 2, label: "day 2 · sat" },
      { day: 3, label: "day 3 · sun" },
    ])
  })

  it("an event has no days", () => {
    expect(photoDayOptions({ isTrip: false, start: "2027-02-05", end: "2027-02-05" })).toEqual([])
  })

  it("a trip with no dates uses the days in its plan", () => {
    expect(photoDayOptions({ isTrip: true, start: null, end: null, planDays: [1, 2] })).toEqual([
      { day: 1, label: "day 1" },
      { day: 2, label: "day 2" },
    ])
  })
})

describe("the day suggested from a photo's date", () => {
  const trip = { isTrip: true, start: "2027-02-05", end: "2027-02-07" }
  it("is the trip day the photo was taken on", () => {
    expect(suggestPhotoDay("2027-02-06T21:14:00", trip)).toBe(2)
  })
  it("is no day when it was taken outside the trip, or the photo has no date", () => {
    expect(suggestPhotoDay("2027-02-09T10:00:00", trip)).toBeNull()
    expect(suggestPhotoDay(null, trip)).toBeNull()
    expect(suggestPhotoDay("2027-02-06T10:00:00", { isTrip: false, start: "2027-02-06", end: "2027-02-06" })).toBeNull()
  })
})

describe("the photos section, grouped by day", () => {
  const options = photoDayOptions({ isTrip: true, start: "2027-02-05", end: "2027-02-07" })
  it("puts days in order, then photos with no day, and leaves out empty days", () => {
    const groups = groupPhotosByDay([photo("a", 2), photo("b", null), photo("c", 1), photo("d", 2)], options, true)
    expect(groups.map((g) => [g.label, g.photos.map((p) => p.id)])).toEqual([
      ["day 1 · fri", ["c"]],
      ["day 2 · sat", ["a", "d"]],
      ["no day", ["b"]],
    ])
  })
  it("an event's photos are one set", () => {
    const groups = groupPhotosByDay([photo("a", null), photo("b", null)], [], false)
    expect(groups).toHaveLength(1)
    expect(groups[0].label).toBe("")
  })
})

describe("the viewer", () => {
  it("counts like 3 of 12", () => {
    expect(viewerCount(2, 12)).toBe("3 of 12")
  })
  it("uses the caption as alt text when there is one", () => {
    expect(photoAlt(photo("a", null, "sunset off the dock"))).toBe("sunset off the dock")
    expect(photoAlt(photo("a", null))).toBe("photo from Priya")
  })
})

describe("resizing before upload", () => {
  it("keeps the longest side at 2000px or less", () => {
    expect(PHOTO_LONGEST_SIDE).toBe(2000)
    expect(fitWithin(4032, 3024)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1500, height: 2000 })
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 })
  })
})

/** A tiny JPEG header with an EXIF DateTimeOriginal, little-endian. */
function jpegWithDate(date: string): ArrayBuffer {
  const ascii = [...date].map((c) => c.charCodeAt(0)).concat(0)
  // TIFF header + IFD0 with one entry pointing at the Exif IFD, which has DateTimeOriginal.
  const tiff: number[] = []
  const u16 = (n: number) => tiff.push(n & 255, (n >> 8) & 255)
  const u32 = (n: number) => tiff.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255)
  tiff.push(0x49, 0x49); u16(42); u32(8)
  u16(1); u16(0x8769); u16(4); u32(1); u32(26); u32(0) // IFD0 at 8: 2+12+4 = 18 bytes -> next at 26
  u16(1); u16(0x9003); u16(2); u32(ascii.length); u32(44); u32(0) // Exif IFD at 26 -> data at 44
  tiff.push(...ascii)
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const len = app1.length + 2
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xd9]).buffer
}

describe("reading the date a photo was taken", () => {
  it("reads the camera's date from a JPEG", () => {
    expect(readPhotoDate(jpegWithDate("2027:02:06 21:14:00"))).toBe("2027-02-06T21:14:00")
  })
  it("gives nothing for a picture with no date", () => {
    expect(readPhotoDate(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)).toBeNull()
    expect(readPhotoDate(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull()
  })
})
