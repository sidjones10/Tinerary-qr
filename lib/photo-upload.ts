"use client"

// Story 64: a picture is made smaller in the browser before it uploads
// (longest side 2000px), and its own "taken" date is read first so the day
// can be suggested. Drawing it again also leaves the camera's location data behind.
import { fitWithin, readPhotoDate } from "@/lib/trip-photos"

export interface PreparedPhoto {
  /** What uploads: the smaller picture, or the original when the browser can't draw it. */
  blob: Blob
  type: string
  ext: string
  width: number | null
  height: number | null
  /** "2027-02-06T21:14:00" from the photo itself, when it has one. */
  takenAt: string | null
}

async function draw(file: File): Promise<{ blob: Blob; width: number; height: number } | null> {
  if (typeof createImageBitmap !== "function") return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  } catch {
    return null
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))
    return blob ? { blob, ...size } : null
  } finally {
    bitmap.close()
  }
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  let takenAt: string | null = null
  try {
    takenAt = readPhotoDate(await file.slice(0, 256 * 1024).arrayBuffer())
  } catch {
    takenAt = null
  }
  // GIFs keep their movement, so they go up as they are.
  const drawn = file.type === "image/gif" ? null : await draw(file)
  if (drawn) return { blob: drawn.blob, type: "image/jpeg", ext: "jpg", width: drawn.width, height: drawn.height, takenAt }
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
  return { blob: file, type: file.type, ext, width: null, height: null, takenAt }
}
