/**
 * Story 105: what search engines are told, and what they are kept away from.
 *
 * Pure, so the sitemap, the plan pages, the place pages, next.config's
 * headers and the tests all agree on one set of rules.
 */
import { placeKey, placeSlug, type PlaceKey } from "@/lib/place-key"
import { stopArea } from "@/lib/stop-address"

/** A plan needs this many stops before search engines are pointed at it. */
export const MIN_STOPS = 3
/** A place gets its own page once this many plans there can be found. */
export const MIN_PLACE_PLANS = 2

/** The site's name, as search engines and link previews show it. */
export const SITE_NAME = "Tinerary"

/** What a private plan's link preview says, and nothing more. */
export const PRIVATE_PLAN_TITLE = "a plan on tinerary"

/**
 * Pages that are never indexed (story 105). Each sends `X-Robots-Tag:
 * noindex` from next.config.mjs and none is in the sitemap. Private plans
 * are told the same by their page's own robots tag, since only the database
 * knows a plan is private.
 *
 * `source` is in next.config's path syntax; `test` is the same rule for
 * code and tests.
 */
export const NOINDEX_ROUTES: { source: string; test: RegExp }[] = [
  // A plan's share link (story 89): 32 hex characters, never guessable.
  { source: "/p/:token([0-9a-fA-F]{32})", test: /^\/p\/[0-9a-f]{32}\/?$/i },
  { source: "/start", test: /^\/start\/?$/ },
  { source: "/start/:path*", test: /^\/start\// },
  { source: "/auth", test: /^\/auth\/?$/ },
  { source: "/auth/:path*", test: /^\/auth\// },
  { source: "/settings", test: /^\/settings\/?$/ },
  { source: "/settings/:path*", test: /^\/settings\// },
  // The signed-in home.
  { source: "/dashboard", test: /^\/dashboard\/?$/ },
  { source: "/dashboard/:path*", test: /^\/dashboard\// },
  // Alerts.
  { source: "/notifications", test: /^\/notifications\/?$/ },
  { source: "/notifications/:path*", test: /^\/notifications\// },
  { source: "/admin", test: /^\/admin\/?$/ },
  { source: "/admin/:path*", test: /^\/admin\// },
  // The save and steal flows (story 94) and a guest's own links.
  { source: "/save/:path*", test: /^\/save\// },
  { source: "/steal/:path*", test: /^\/steal\// },
]

export const NOINDEX_HEADER = { key: "X-Robots-Tag", value: "noindex, nofollow" } as const

/** True for an address search engines must leave out. */
export function isNoindexPath(path: string): boolean {
  const clean = path.split(/[?#]/)[0] || "/"
  return NOINDEX_ROUTES.some((route) => route.test.test(clean))
}

/** "TEST NOLA round 5", "test dinner". Testers mark their plans this way. */
export function isTestTitle(title: string | null | undefined): boolean {
  const text = (title ?? "").trim()
  return /^test\b/i.test(text) || /\bTEST\b/.test(text)
}

/** A plan as the sitemap and the place pages weigh it. */
export interface IndexCandidate {
  id: string
  slug: string | null
  title: string
  location: string | null
  kind: "trip" | "event"
  stopCount: number
  /** Public: on discover, not hidden. */
  listed: boolean
  /** Its owner is a test account (profiles.is_test_account). */
  testAccount?: boolean
  updatedAt?: string | null
  firstStops?: string[]
  imageUrl?: string | null
}

/** Whether search engines should be pointed at this plan. */
export function isIndexable(plan: Pick<IndexCandidate, "title" | "location" | "stopCount" | "listed" | "testAccount">): boolean {
  if (!plan.listed) return false
  if (plan.testAccount) return false
  if (!(plan.title ?? "").trim() || isTestTitle(plan.title)) return false
  if (!placeKey(plan.location)) return false
  return plan.stopCount >= MIN_STOPS
}

/** The plans that may be found, in the order given. */
export function indexablePlans<T extends IndexCandidate>(plans: T[]): T[] {
  return plans.filter(isIndexable)
}

/** The place a plan's title and description name: the town, as typed. */
export function placeLabel(location: string | null | undefined): string | null {
  const area = stopArea(location)
  if (!area) return null
  const first = area.split(",").map((part) => part.trim()).find((part) => part && !/^\d/.test(part))
  return first || null
}

/**
 * The search title, before the site's " · Tinerary" is added.
 * Trip: "new orleans, three days: 3-day New Orleans itinerary".
 * Event: "the crawl: a night out in San Antonio".
 */
export function planSearchTitle(plan: { title: string; isTrip: boolean; days: number | null; location: string | null }): string {
  const title = plan.title.trim()
  const place = placeLabel(plan.location)
  if (!place) return title
  if (!plan.isTrip) return `${title}: a night out in ${place}`
  return plan.days && plan.days > 1 ? `${title}: ${plan.days}-day ${place} itinerary` : `${title}: ${place} itinerary`
}

function listWords(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ""
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

/**
 * One sentence: the place, the length and the first three stops.
 * "a 3-day trip in New Orleans, LA: café du monde, frenchmen street and city park."
 */
export function planSearchDescription(plan: { isTrip: boolean; days: number | null; location: string | null; stops: string[] }): string {
  const area = stopArea(plan.location)
  const stops = plan.stops.map((s) => s.trim()).filter(Boolean).slice(0, 3)
  const what = plan.isTrip ? (plan.days && plan.days > 1 ? `a ${plan.days}-day trip` : "a trip") : "a night out"
  const where = area ? ` in ${area}` : ""
  const tail = stops.length ? `: ${listWords(stops)}.` : "."
  return `${what}${where}${tail}`.slice(0, 300)
}

/**
 * Structured data for a public plan: a TouristTrip with its stops in order.
 * Public fields only: the title, the area, stop names and their areas.
 */
export function planJsonLd(plan: {
  url: string
  title: string
  description: string
  location: string | null
  imageUrl?: string | null
  stops: { name: string; area?: string | null }[]
}): Record<string, unknown> {
  const area = stopArea(plan.location)
  return {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: plan.title,
    description: plan.description,
    url: plan.url,
    ...(plan.imageUrl ? { image: plan.imageUrl } : {}),
    ...(area ? { contentLocation: { "@type": "Place", name: area } } : {}),
    itinerary: {
      "@type": "ItemList",
      numberOfItems: plan.stops.length,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      itemListElement: plan.stops.map((stop, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Place",
          name: stop.name,
          ...(stop.area ? { address: stopArea(stop.area) ?? undefined } : {}),
        },
      })),
    },
  }
}

/** Organization and WebSite for the homepage. */
export function siteJsonLd(origin: string, sameAs: string[]): Record<string, unknown>[] {
  const links = sameAs.filter(Boolean)
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: SITE_NAME,
      url: `${origin}/`,
      logo: `${origin}/icons/icon-512x512.png`,
      ...(links.length ? { sameAs: links } : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_NAME,
      url: `${origin}/`,
    },
  ]
}

/** JSON for a <script type="application/ld+json">, safe to put in HTML. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data, (_key, value) => (value === undefined ? undefined : value)).replace(/</g, "\\u003c")
}

export interface PlacePage {
  slug: string
  /** The town, lowercase, as place mode matches it: "new orleans". */
  name: string
  region: string | null
  plans: IndexCandidate[]
}

/**
 * The place pages: each town with at least two plans that can be found, most
 * plans first. With `min` 1, also the towns whose page opens (discover links
 * to it) but stays out of the sitemap and search engines until a second plan.
 */
export function placePages(plans: IndexCandidate[], min = MIN_PLACE_PLANS): PlacePage[] {
  const byPlace = new Map<string, PlacePage>()
  for (const plan of indexablePlans(plans)) {
    const key: PlaceKey | null = placeKey(plan.location)
    const slug = placeSlug(key)
    if (!key || !slug) continue
    const page = byPlace.get(slug) ?? { slug, name: key.town, region: key.region, plans: [] }
    if (!page.region && key.region) page.region = key.region
    page.plans.push(plan)
    byPlace.set(slug, page)
  }
  return [...byPlace.values()]
    .filter((page) => page.plans.length >= min)
    .sort((a, b) => b.plans.length - a.plans.length || a.name.localeCompare(b.name))
}

/** /places/new-orleans */
export function placePath(slug: string): string {
  return `/places/${slug}`
}

/** The H1 of a place page. */
export function placeHeading(name: string): string {
  return `${name} trips and nights out`
}

/**
 * Other place pages to link from one: the same state or country first,
 * then the rest, at most six.
 */
export function nearbyPlaces(page: PlacePage, all: PlacePage[], limit = 6): PlacePage[] {
  const others = all.filter((p) => p.slug !== page.slug)
  const same = others.filter((p) => page.region && p.region === page.region)
  const rest = others.filter((p) => !same.includes(p))
  return [...same, ...rest].slice(0, limit)
}
