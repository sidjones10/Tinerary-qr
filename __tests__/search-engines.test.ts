/**
 * Story 105: search engines can find tinerary and its plans, and nothing
 * that should stay out of them.
 */
import { readFileSync } from "fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { IndexCandidate } from "@/lib/seo"
import type { SharedTrip } from "@/lib/trip-share"
import type { TripPageTrip } from "@/components/trip-page/trip-page-view"

const candidates = vi.fn<() => Promise<IndexCandidate[]>>()
vi.mock("@/lib/seo-data", () => ({ fetchIndexCandidates: () => candidates() }))

const getPublicTripForSharing = vi.fn<(id: string) => Promise<SharedTrip | null>>()
vi.mock("@/lib/trip-share", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/trip-share")>()),
  getPublicTripForSharing: (id: string) => getPublicTripForSharing(id),
}))
const loadPublicTripPage = vi.fn<(id: string) => Promise<TripPageTrip | null>>()
vi.mock("@/lib/trip-page-server", () => ({ loadPublicTripPage: (id: string) => loadPublicTripPage(id) }))

import sitemap from "@/app/sitemap"
import robots from "@/app/robots"
import nextConfig from "@/next.config.mjs"
import { tripMetadata } from "@/lib/trip-metadata"
import { metadata as homeMetadata } from "@/app/page"
import {
  isIndexable,
  isNoindexPath,
  isTestTitle,
  placePages,
  planSearchDescription,
  planSearchTitle,
  PRIVATE_PLAN_TITLE,
} from "@/lib/seo"

const WWW = "https://www.tinerary.com"

function plan(over: Partial<IndexCandidate>): IndexCandidate {
  return {
    id: crypto.randomUUID(),
    slug: "a-plan",
    title: "a plan",
    location: "New Orleans, LA",
    kind: "trip",
    stopCount: 5,
    listed: true,
    updatedAt: "2026-12-01T10:00:00Z",
    ...over,
  }
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://tinerary.com")
  candidates.mockReset()
  getPublicTripForSharing.mockReset()
  loadPublicTripPage.mockReset()
})

describe("one address for the site", () => {
  it("robots.txt points at the sitemap on www", () => {
    const rules = robots()
    expect(rules.sitemap).toBe(`${WWW}/sitemap.xml`)
    expect(rules.host).toBe(WWW)
  })

  it("robots.txt lets crawlers reach the pages that say noindex, so they can read it", () => {
    const disallowed = [rules()].flat().flatMap((r) => [r.disallow ?? []].flat())
    for (const path of ["/settings", "/auth/", "/dashboard", "/notifications"]) expect(disallowed).not.toContain(path)
    function rules() {
      return robots().rules
    }
  })

  it("every sitemap address is on www", async () => {
    candidates.mockResolvedValue([plan({ slug: "nola-one" }), plan({ slug: "nola-two" })])
    const entries = await sitemap()
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) expect(entry.url.startsWith(`${WWW}/`)).toBe(true)
  })
})

describe("the sitemap lists only what should be found", () => {
  it("has the public pages and leaves out journal, press, pricing, browse and search", async () => {
    candidates.mockResolvedValue([])
    const urls = (await sitemap()).map((e) => e.url)
    for (const path of ["/", "/discover", "/explore", "/about", "/terms", "/privacy"]) expect(urls).toContain(`${WWW}${path}`)
    for (const path of ["/journal", "/press", "/pricing", "/browse", "/search"]) expect(urls).not.toContain(`${WWW}${path}`)
  })

  it("contains no private, test or thin plan", async () => {
    candidates.mockResolvedValue([
      plan({ slug: "good-one" }),
      plan({ slug: "private-one", listed: false }),
      plan({ slug: "test-nola", title: "TEST NOLA round 5" }),
      plan({ slug: "tester-account", testAccount: true }),
      plan({ slug: "galentines-day", title: "Galentine's Day", stopCount: 1 }),
      plan({ slug: "two-stops", stopCount: 2 }),
      plan({ slug: "no-place", location: "" }),
    ])
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).toContain(`${WWW}/p/good-one`)
    for (const slug of ["private-one", "test-nola", "tester-account", "galentines-day", "two-stops", "no-place"]) {
      expect(urls).not.toContain(`${WWW}/p/${slug}`)
    }
  })

  it("never lists a share link", async () => {
    candidates.mockResolvedValue([plan({ slug: null, id: "3a365c3d-0824-4b88-9b1b-04b5043a848e" })])
    for (const entry of await sitemap()) expect(entry.url).not.toMatch(/\/p\/[0-9a-f]{32}/)
  })

  it("gives every entry a last-changed date, a plan's own one for a plan", async () => {
    candidates.mockResolvedValue([plan({ slug: "good-one", updatedAt: "2026-11-03T08:00:00Z" })])
    const entries = await sitemap()
    for (const entry of entries) expect(entry.lastModified).toBeTruthy()
    const one = entries.find((e) => e.url.endsWith("/p/good-one"))
    expect(new Date(one!.lastModified as Date).toISOString()).toBe("2026-11-03T08:00:00.000Z")
  })

  it("lists a place page for each place with two plans that can be found", async () => {
    candidates.mockResolvedValue([
      plan({ slug: "nola-one", location: "New Orleans, LA" }),
      plan({ slug: "nola-two", location: "new orleans" }),
      plan({ slug: "miami-one", location: "Miami, FL" }),
      plan({ slug: "miami-test", location: "Miami, FL", title: "TEST miami" }),
    ])
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).toContain(`${WWW}/places`)
    expect(urls).toContain(`${WWW}/places/new-orleans`)
    expect(urls).not.toContain(`${WWW}/places/miami`)
  })
})

describe("what must never be indexed", () => {
  const headerRules = async () => (await (nextConfig as { headers: () => Promise<any[]> }).headers())

  function matches(source: string, path: string): boolean {
    // next.config path syntax, enough of it for these rules.
    const pattern = source
      .replace(/:(\w+)\(([^)]+)\)/g, "($2)")
      .replace(/:(\w+)\*/g, ".*")
      .replace(/:(\w+)/g, "[^/]+")
    return new RegExp(`^${pattern}$`).test(path)
  }

  async function robotsHeader(path: string): Promise<string | null> {
    let value: string | null = null
    for (const rule of await headerRules()) {
      if (!matches(rule.source, path)) continue
      for (const h of rule.headers) if (h.key.toLowerCase() === "x-robots-tag") value = h.value
    }
    return value
  }

  it("a private plan's share link returns a noindex header", async () => {
    expect(await robotsHeader("/p/3f0c9a1b2c3d4e5f60718293a4b5c6d7")).toMatch(/noindex/)
  })

  it("start, sign-in, settings, home, alerts and admin return a noindex header", async () => {
    for (const path of ["/start", "/start/plan", "/auth", "/auth/forgot-password", "/settings", "/dashboard", "/notifications", "/admin", "/admin/homepage"]) {
      expect(await robotsHeader(path), path).toMatch(/noindex/)
    }
  })

  it("a public plan's readable address, discover and the place pages are left to be indexed", async () => {
    for (const path of ["/p/new-orleans-three-days", "/discover", "/places/new-orleans", "/", "/about"]) {
      expect(await robotsHeader(path), path).toBeNull()
    }
  })

  it("isNoindexPath agrees with the headers", () => {
    expect(isNoindexPath("/p/3f0c9a1b2c3d4e5f60718293a4b5c6d7")).toBe(true)
    expect(isNoindexPath("/p/the-crawl")).toBe(false)
    expect(isNoindexPath("/settings?tab=privacy")).toBe(true)
  })

  it("a private plan's link preview says only 'a plan on tinerary'", async () => {
    getPublicTripForSharing.mockResolvedValue({
      id: "3a365c3d-0824-4b88-9b1b-04b5043a848e",
      slug: "secret-bday",
      title: "maya's surprise party",
      description: null,
      location: "Rosario's, San Antonio",
      imageUrl: "https://cdn.example.com/party.jpg",
      dateRange: "sat, feb 7",
      stops: ["Rosario's", "the bar"],
      listed: false,
    })
    const meta = await tripMetadata("3a365c3d-0824-4b88-9b1b-04b5043a848e")
    const text = JSON.stringify(meta)
    expect(meta.title).toEqual({ absolute: PRIVATE_PLAN_TITLE })
    expect(meta.openGraph?.title).toBe(PRIVATE_PLAN_TITLE)
    expect(meta.robots).toMatchObject({ index: false })
    for (const secret of ["maya", "Rosario", "the bar", "party.jpg", "feb 7"]) expect(text).not.toContain(secret)
  })
})

describe("plan pages", () => {
  const ID = "3a365c3d-0824-4b88-9b1b-04b5043a848e"
  const shared: SharedTrip = {
    id: ID,
    slug: "we-take-over-new-orleans",
    title: "We Take Over New Orleans",
    description: null,
    location: "New Orleans, LA",
    imageUrl: null,
    dateRange: null,
    stops: ["Café du Monde", "Frenchmen Street", "City Park"],
    listed: true,
  }
  const page = (over: Partial<TripPageTrip> = {}): TripPageTrip =>
    ({
      id: ID,
      slug: "we-take-over-new-orleans",
      title: "We Take Over New Orleans",
      isTrip: true,
      location: "New Orleans, LA",
      start_date: null,
      end_date: null,
      date_tbd: true,
      user_id: null,
      host_name: "sid",
      host_avatar: null,
      host_profile_open: true,
      listed: true,
      on_plan: false,
      days: [1, 2, 3].map((n) => ({
        key: `d${n}`,
        label: `day ${n}`,
        activities: [{ id: `s${n}`, title: ["Café du Monde", "Frenchmen Street", "City Park"][n - 1], location: "New Orleans" }],
      })),
      ...over,
    }) as unknown as TripPageTrip

  it("has exactly one canonical link, on www", async () => {
    getPublicTripForSharing.mockResolvedValue(shared)
    loadPublicTripPage.mockResolvedValue(page())
    const meta = await tripMetadata(ID)
    expect([meta.alternates?.canonical].flat()).toEqual([`${WWW}/p/we-take-over-new-orleans`])
    expect(meta.openGraph?.url).toBe(`${WWW}/p/we-take-over-new-orleans`)
  })

  it("titles a trip '[title]: [n]-day [place] itinerary' and describes it in one sentence", async () => {
    getPublicTripForSharing.mockResolvedValue(shared)
    loadPublicTripPage.mockResolvedValue(page())
    const meta = await tripMetadata(ID)
    expect(meta.title).toBe("We Take Over New Orleans: 3-day New Orleans itinerary")
    expect(meta.description).toBe("a 3-day trip in New Orleans, LA: Café du Monde, Frenchmen Street and City Park. steal this trip on tinerary.")
  })

  it("titles an event '[title]: a night out in [place]'", () => {
    expect(planSearchTitle({ title: "The Crawl", isTrip: false, days: 1, location: "San Antonio, TX" })).toBe(
      "The Crawl: a night out in San Antonio",
    )
    expect(planSearchDescription({ isTrip: false, days: 1, location: "San Antonio, TX", stops: ["a", "b"] })).toBe(
      "a night out in San Antonio, TX: a and b.",
    )
  })

  it("a public plan too thin to list is kept out of search engines but still previews", async () => {
    getPublicTripForSharing.mockResolvedValue({ ...shared, stops: ["one"] })
    loadPublicTripPage.mockResolvedValue(page({ days: page().days.slice(0, 1) }))
    const meta = await tripMetadata(ID)
    expect(meta.robots).toMatchObject({ index: false })
    expect(meta.openGraph?.title).toBe("We Take Over New Orleans")
  })
})

describe("the homepage", () => {
  it("has the server-rendered search title and a matching description", () => {
    expect(homeMetadata.title).toEqual({ absolute: "Tinerary: plan a trip, add your people, or steal one" })
    expect(String(homeMetadata.description)).toMatch(/plan/)
  })

  it("carries Organization and WebSite structured data with the social accounts", () => {
    const source = readFileSync("app/page.tsx", "utf8")
    expect(source).toContain("siteJsonLd(")
    expect(source).toContain("application/ld+json")
  })

  it("the about page says the name once in a sentence search engines can read", () => {
    expect(readFileSync("app/about/page.tsx", "utf8")).toContain("tinerary, like itinerary without the i.")
  })
})

describe("rules", () => {
  it("knows a test plan by its title", () => {
    expect(isTestTitle("TEST NOLA round 5")).toBe(true)
    expect(isTestTitle("test dinner")).toBe(true)
    expect(isTestTitle("testaccio food walk")).toBe(false)
    expect(isTestTitle("the contest")).toBe(false)
  })

  it("needs a place and three stops", () => {
    expect(isIndexable(plan({}))).toBe(true)
    expect(isIndexable(plan({ stopCount: 2 }))).toBe(false)
    expect(isIndexable(plan({ location: null }))).toBe(false)
  })

  it("groups place pages by town, as discover's place mode does", () => {
    const pages = placePages([
      plan({ location: "NYC" }),
      plan({ location: "New York, NY" }),
      plan({ location: "Paris, France" }),
    ])
    expect(pages.map((p) => p.slug)).toEqual(["new-york"])
    expect(pages[0].plans).toHaveLength(2)
  })
})

describe("next.config and lib/seo agree", () => {
  it("lists the same noindex addresses", async () => {
    const { NOINDEX_ROUTES } = await import("@/lib/seo")
    const rules = await (nextConfig as { headers: () => Promise<{ source: string; headers: { key: string }[] }[]> }).headers()
    const sources = rules.filter((r) => r.headers.some((h) => h.key === "X-Robots-Tag")).map((r) => r.source)
    expect(sources.sort()).toEqual(NOINDEX_ROUTES.map((r) => r.source).sort())
  })
})

describe("structured data for a plan", () => {
  it("lists the stops in order with their area only, never a street address", async () => {
    const { planJsonLd } = await import("@/lib/seo")
    const data = planJsonLd({
      url: `${WWW}/p/marfa`,
      title: "marfa weekend",
      description: "a 2-day trip in Marfa, TX: a and b.",
      location: "Marfa, TX",
      stops: [
        { name: "breakfast", area: "500 Main St, Marfa, TX" },
        { name: "prada marfa", area: "Valentine, TX" },
      ],
    }) as any
    const text = JSON.stringify(data)
    expect(text).not.toContain("500 Main")
    expect(data["@type"]).toBe("TouristTrip")
    expect(data.itinerary.itemListElement.map((i: any) => [i.position, i.item.name])).toEqual([
      [1, "breakfast"],
      [2, "prada marfa"],
    ])
  })
})
