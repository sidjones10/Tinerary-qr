/**
 * Links that end up on paper.
 *
 * A printed card outlives the deployment that rendered it, so these never
 * follow the request origin or an env var: a card printed from a preview
 * build or localhost must still point at the real site.
 */
export const PRINT_HOST = "tinerary.com"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHORT = /^[0-9a-f]{8}$/i

/** The first block of the trip's id: short enough to type from a card. */
export function printShortId(tripId: string): string {
  return tripId.slice(0, 8).toLowerCase()
}

/** What the card shows next to the QR code, e.g. `tinerary.com/i/1a2b3c4d`. */
export function printShortUrl(tripId: string): string {
  return `${PRINT_HOST}/i/${printShortId(tripId)}`
}

/** What the QR code encodes: the trip's canonical page on the real site. */
export function printQrUrl(tripId: string): string {
  return `https://${PRINT_HOST}/event/${tripId}`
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
