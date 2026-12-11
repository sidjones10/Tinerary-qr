/**
 * The one address a trip or event is shared as: /p/<slug>.
 *
 * For a public trip the slug is readable, made from its title
 * (/p/austin-weekend). For a private one it is random, 32 characters with
 * nothing of the title in it (/p/3f0c…), so it cannot be guessed. The
 * database decides which (supabase/migrations/105_private_links.sql); the
 * `slug` a row carries is always the one to hand out.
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

const PRIVATE = /^[0-9a-f]{32}$/

/** True for the random address of a private trip. */
export function isPrivateTripLink(slug: string): boolean {
  return PRIVATE.test(slug)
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

/**
 * The mark the plan's own shares put on its link (story 83). Copy link from
 * the owner, the send screen and add people hand out `/p/<slug>?share=1`;
 * discover, explore and profile cards link to the plain address. Only
 * someone who came by the shared link is asked "are you in?".
 */
export const SHARE_PARAM = "share"

/** The link the owner (or someone on the plan) sends to friends. */
export function tripShareUrl(trip: TripRef, origin: string): string {
  return `${tripUrl(trip, origin)}?${SHARE_PARAM}=1`
}

/** True when the address carries the share mark. */
export function cameByShareLink(search: string): boolean {
  return new URLSearchParams(search).has(SHARE_PARAM)
}
