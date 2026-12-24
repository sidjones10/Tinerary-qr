/**
 * Story 98: the logged-out homepage. Pure, so the page, the link preview, the
 * admin screen and the tests agree on the words, the links and what a
 * featured card shows. Which plans are featured, and whether each still may
 * be, is decided in the database: supabase/migrations/133_homepage_featured.sql.
 */
import { shownName } from "@/lib/display-name"
import { generalizeLocation } from "@/lib/location-utils"
import { stealHref } from "@/lib/steal"
import { placeForCards } from "@/lib/stop-address"
import { lengthLine } from "@/lib/trip-page"
import { tripPath } from "@/lib/trip-link"

export const HOME_TITLE = "tinerary: plan a trip, add your people, or steal one"
/** Story 105: the title tag search engines show. The name is capitalised there only. */
export const HOME_SEARCH_TITLE = "Tinerary: plan a trip, add your people, or steal one"
/**
 * The meta description. Kept different from the hero's sub line and near 150
 * characters: when it was a copy of the sub, Google quoted the page instead
 * and ran the buttons into it ("...free. start somethingsteal a trip.").
 */
export const HOME_DESCRIPTION =
  "your trip deserves to leave the group chat. plan a trip or a night out, add your people with just a first name, or steal a trip someone already went on. free."

export const HOME_COPY = {
  headline: "your trip deserves to leave the group chat.",
  sub: "plan it, add your people, or steal a trip from someone who already went. free.",
  start: "start something",
  steal: "steal a trip",
  featured: "featured trips",
  how: "how it works",
  step1: "start a trip or a night out",
  step1Text: "a name and a place is enough to begin.",
  step2: "add your people",
  step2Text: "no sign-up. just a first name.",
  step3: "or steal one",
  step3Text: "copy a trip someone already took, then make it yours.",
  answers: ["i'm in", "maybe", "can't"] as const,
  bottomLine: "free, and your people never need an account.",
  emailLabel: "get new trips by email",
  emailOptional: "optional. new trips only, nothing else.",
  emailButton: "send me new trips",
  madeBy: "made by",
  stealThisTrip: "steal this trip",
} as const

export const START_PATH = "/start"
export const DISCOVER_PATH = "/discover"

/** What step 2 shows: the shape of a real link, never a real plan's. */
export const EXAMPLE_LINK = "tinerary.com/p/…"

/**
 * Sid's own photo of Ammoudi Bay under Oia, in the sizes the page shows it.
 * The phone hero is 9:16, the desktop card 4:5. Every file is under 300 KB
 * (checked by __tests__/homepage.test.ts).
 */
export const HERO_PHOTO = {
  alt: "the steps down to ammoudi bay, under oia, santorini",
  phone: {
    src: "/home/santorini-hero-828.jpg",
    srcSet: "/home/santorini-hero-480.jpg 480w, /home/santorini-hero-828.jpg 828w, /home/santorini-hero-1080.jpg 1080w",
    sizes: "100vw",
    width: 1080,
    height: 1920,
  },
  desktop: {
    src: "/home/santorini-card-480.jpg",
    srcSet: "/home/santorini-card-480.jpg 480w, /home/santorini-card-960.jpg 960w",
    sizes: "420px",
    width: 960,
    height: 1200,
  },
} as const

/** Where the phone hero switches to the desktop layout (Tailwind's lg). */
export const DESKTOP_QUERY = "(min-width: 1024px)"

/** The sizes a featured card's photo is shown at, for its srcset. */
export const FEATURED_SIZES = "(min-width: 1024px) 352px, (min-width: 640px) 45vw, 100vw"
/** Homepage card copies: 4:5, 480 and 960 wide, each under this many bytes. */
export const CARD_RATIO = 4 / 5
export const CARD_WIDTHS = [480, 960] as const
export const MAX_IMAGE_BYTES = 300 * 1024

/** A row of homepage_featured() (migration 133). */
export interface HomepageFeaturedRow {
  position?: number | null
  id: string
  slug: string | null
  title: string | null
  kind: string | null
  location: string | null
  share_precise_location?: boolean | null
  start_date?: string | null
  end_date?: string | null
  date_tbd?: boolean | null
  stop_count?: number | null
  day_count?: number | null
  author_name?: string | null
  author_username?: string | null
  cover_url?: string | null
  card_url?: string | null
  card_url_2x?: string | null
  card_width?: number | null
  card_height?: number | null
}

export interface FeaturedCard {
  id: string
  href: string
  stealHref: string
  /** As the owner typed it. */
  title: string
  /** As typed, made general when the owner hides exact places (story 63). */
  place: string
  length: string
  madeBy: string
  image: { src: string; srcSet: string | null; width: number; height: number; alt: string }
}

/**
 * A featured row made into a card. Rows missing what a card must show (a
 * title, a place, a photo) are dropped rather than shown with placeholders.
 */
export function toFeaturedCard(row: HomepageFeaturedRow): FeaturedCard | null {
  const title = row.title ?? ""
  const raw = typeof row.location === "string" ? row.location : ""
  const place = placeForCards(row.share_precise_location === false ? generalizeLocation(raw) : raw) ?? ""
  const src = row.card_url || row.cover_url || ""
  if (!row.id || !title.trim() || !place.trim() || !src) return null

  const srcSet =
    row.card_url && row.card_url_2x ? `${row.card_url} ${CARD_WIDTHS[0]}w, ${row.card_url_2x} ${CARD_WIDTHS[1]}w` : null
  const author = shownName({ name: row.author_name ?? null, username: row.author_username ?? null })

  return {
    id: row.id,
    href: tripPath({ id: row.id, slug: row.slug }),
    stealHref: stealHref(row.id),
    title,
    place,
    length: lengthLine({
      isTrip: row.kind !== "event",
      days: row.day_count && row.day_count > 0 ? row.day_count : null,
      stops: Number(row.stop_count) || 0,
    }),
    madeBy: author ? `${HOME_COPY.madeBy} ${author}` : "",
    image: {
      src,
      srcSet,
      width: row.card_width || CARD_WIDTHS[1],
      height: row.card_height || Math.round(CARD_WIDTHS[1] / CARD_RATIO),
      alt: `photo of ${place}`,
    },
  }
}

/** At most three cards, in Sid's order. */
export function featuredCards(rows: HomepageFeaturedRow[] | null | undefined): FeaturedCard[] {
  return [...(rows ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map(toFeaturedCard)
    .filter((card): card is FeaturedCard => card !== null)
    .slice(0, 3)
}

/**
 * "Why tinerary" broken into short lines: one sentence per line, paragraphs
 * kept apart. The words are the site copy exactly as an admin typed them.
 */
export function shortLines(body: string): string[] {
  return body
    .split(/\n\s*\n|\n/)
    .flatMap((paragraph) => paragraph.match(/[^.!?]+[.!?]+["'”’)]*|[^.!?]+$/g) ?? [])
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Whether the request carries a Supabase session cookie. Not proof of who
 * someone is (the page checks that), only a hint: without one the homepage
 * is sent straight away, with no wait for an account check.
 */
export function hasSessionCookie(names: string[]): boolean {
  return names.some((name) => /^sb-.+-auth-token(\.\d+)?$/.test(name))
}

export interface FooterLink {
  href: string
  label: string
  external?: boolean
}

/**
 * Sid's accounts and contact address. Left empty, a link is left out rather
 * than pointed somewhere that isn't his.
 */
export const SOCIAL = {
  instagram: process.env.NEXT_PUBLIC_INSTAGRAM_URL || "",
  tiktok: process.env.NEXT_PUBLIC_TIKTOK_URL || "",
  contact: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "support@tinerary.com",
}

/**
 * The public footer. auteurs, journal and press stay reachable by address
 * but are left out until they have real content.
 */
export function footerLinks(social: { instagram: string; tiktok: string; contact: string } = SOCIAL): FooterLink[] {
  const links: FooterLink[] = [
    { href: "/discover", label: "discover" },
    { href: "/explore", label: "explore" },
    // Story 105: every place page is one tap from every public page.
    { href: "/places", label: "places" },
    { href: "/about", label: "about" },
    { href: "/terms", label: "terms" },
    { href: "/privacy", label: "privacy" },
  ]
  if (social.instagram) links.push({ href: social.instagram, label: "instagram", external: true })
  if (social.tiktok) links.push({ href: social.tiktok, label: "tiktok", external: true })
  if (social.contact) links.push({ href: `mailto:${social.contact}`, label: social.contact, external: true })
  return links
}

/**
 * How opaque the brand gradient is behind the phone hero's words, over the
 * photo. Ink text stays at WCAG AA (4.5:1) even over a pure black photo,
 * where the gradient is at its darker, pink end; see heroTextContrast.
 */
export const HERO_PANEL_ALPHA = 0.85
/** The lighter tint over the part of the photo with no words on it. */
export const HERO_TINT_ALPHA = 0.3

const INK = [31, 20, 32]
const PINK = [255, 111, 165]
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Contrast of ink text on the gradient at this opacity over a black photo. */
export function heroTextContrast(alpha: number): number {
  const under = PINK.map((v) => v * alpha)
  return (luminance(under) + 0.05) / (luminance(INK) + 0.05)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * What an admin pasted to feature a plan: its id, or any of its links
 * (tinerary.com/p/<address>, /event/<id>, /steal/<id>).
 */
export function planRefFromInput(input: string): { id: string } | { address: string } | null {
  const text = (input ?? "").trim()
  if (!text) return null
  if (UUID.test(text)) return { id: text.toLowerCase() }
  const path = text.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0]
  const parts = path.split("/").filter(Boolean)
  const last = parts.at(-1) ?? ""
  if (UUID.test(last)) return { id: last.toLowerCase() }
  if (parts.length >= 2 && parts.at(-2) === "p" && last) return { address: decodeURIComponent(last).toLowerCase() }
  return null
}

/** The homepage copies of a cover live next to the plan's own cover files. */
export function cardImagePath(itineraryId: string, width: number): string {
  return `${itineraryId}/home-${width}.jpg`
}
