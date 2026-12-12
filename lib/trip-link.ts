/**
 * A plan's addresses (story 89, supabase/migrations/131_links_never_die.sql).
 *
 *   share link   /p/<32 random hex characters>. Made with the plan, never
 *                changes. The only link "add people", "copy link", print
 *                cards, QR codes and emails to people on the plan give out.
 *                Only the owner and people on the plan can read it
 *                (trip_share_token), so it is passed in as `shareToken`.
 *   readable     /p/<slug>, from the title, made once and never changed.
 *                Discover, profiles and search engines link to it.
 *
 * Every address a plan has ever had keeps opening it. /event/<id> still works
 * too, so a link built from an id alone lands in the same place.
 */
export interface TripRef {
  id: string
  slug?: string | null
  /** The share link's token, when the person holding this ref may have it. */
  shareToken?: string | null
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** True for something that could be a slug: lowercase words joined by hyphens. */
export function isTripSlug(value: string): boolean {
  return value.length <= 64 && SLUG.test(value)
}

const SHARE_TOKEN = /^[0-9a-f]{32}$/

/** True for a share link's token: 32 random hex characters. */
export function isShareToken(value: string): boolean {
  return SHARE_TOKEN.test(value)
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

/**
 * The link the owner (or someone on the plan) sends to friends: the plan's
 * share link. Without its token (someone not on the plan) it falls back to
 * the readable address with the story 83 share mark.
 */
export function tripShareUrl(trip: TripRef, origin: string): string {
  if (trip.shareToken && isShareToken(trip.shareToken)) return `${origin.replace(/\/$/, "")}/p/${trip.shareToken}`
  return `${tripUrl(trip, origin)}?${SHARE_PARAM}=1`
}

/** True when the address carries the share mark. */
export function cameByShareLink(search: string): boolean {
  return new URLSearchParams(search).has(SHARE_PARAM)
}
