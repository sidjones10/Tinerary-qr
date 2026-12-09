/**
 * The one address a trip or event is shared as: /p/<slug>.
 *
 * /event/<id> still works and redirects here, so a link built from an id
 * alone (an old email, a notification) lands in the same place.
 */
export interface TripRef {
  id: string
  slug?: string | null
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** True for something that could be a slug: lowercase words joined by hyphens. */
export function isTripSlug(value: string): boolean {
  return value.length <= 64 && SLUG.test(value)
}

/** Path of the trip page: the short one when the slug is known. */
export function tripPath(trip: TripRef): string {
  return trip.slug && isTripSlug(trip.slug) ? `/p/${trip.slug}` : `/event/${trip.id}`
}

/** Absolute link on the given origin, with no query string or trailing slash. */
export function tripUrl(trip: TripRef, origin: string): string {
  return `${origin.replace(/\/$/, "")}${tripPath(trip)}`
}

/** The public origin as the browser or the build knows it. */
export function publicOrigin(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    (typeof window !== "undefined" ? window.location.origin : "")
  ).replace(/\/$/, "")
}
