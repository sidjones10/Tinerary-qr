/**
 * Links that end up on paper.
 *
 * A printed card outlives the deployment that rendered it, so these never
 * follow the request origin or an env var: a card printed from a preview
 * build or localhost must still point at the real site.
 */
import { isShareToken, tripPath, type TripRef } from "@/lib/trip-link"

export const PRINT_HOST = "tinerary.com"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHORT = /^[0-9a-f]{8}$/i

/** The first block of the trip's id: short enough to type from a card. */
export function printShortId(tripId: string): string {
  return tripId.slice(0, 8).toLowerCase()
}

/** The path paper carries: the plan's share link (story 89), which never changes. */
function printPath(trip: TripRef): string {
  return trip.shareToken && isShareToken(trip.shareToken) ? `/p/${trip.shareToken}` : tripPath(trip)
}

/**
 * What the card shows next to the QR code: the share link,
 * `tinerary.com/p/3f0c…`. Without one, the readable address; a trip with no
 * slug to hand falls back to the id form, `tinerary.com/i/1a2b3c4d`.
 */
export function printShortUrl(trip: TripRef): string {
  return trip.shareToken || trip.slug ? `${PRINT_HOST}${printPath(trip)}` : `${PRINT_HOST}/i/${printShortId(trip.id)}`
}

/** What the QR code encodes: the same link, on the real site. */
export function printQrUrl(trip: TripRef): string {
  return `https://${PRINT_HOST}${printPath(trip)}`
}

export type ShortLinkTarget =
  | { kind: "id"; id: string }
  | { kind: "range"; from: string; to: string }
  | null

/**
 * Turn the `[id]` of `/i/[id]` into a lookup: a full id is used as is, an
 * eight-character short id becomes the range of ids that start with it.
 */
export function parseShortLink(raw: string): ShortLinkTarget {
  const value = raw.trim().toLowerCase()
  if (UUID.test(value)) return { kind: "id", id: value }
  if (SHORT.test(value)) {
    return {
      kind: "range",
      from: `${value}-0000-0000-0000-000000000000`,
      to: `${value}-ffff-ffff-ffff-ffffffffffff`,
    }
  }
  return null
}
