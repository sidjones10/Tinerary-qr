import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SharedTrip } from "@/lib/trip-share"

const getPublicTripForSharing = vi.fn<(id: string) => Promise<SharedTrip | null>>()
const resolveTripSlug = vi.fn<(slug: string) => Promise<string | null>>()
// Story 89: the /p/ page asks what the address is; these tests only care whether it leads to ID.
const resolveTripAddress = async (slug: string) => {
  const id = await resolveTripSlug(slug)
  return id ? { found: true as const, id, kind: "legacy" as const, deleted: false, slug: null, public: false } : { found: false as const }
}

vi.mock("@/lib/trip-share", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/trip-share")>()),
  getPublicTripForSharing: (id: string) => getPublicTripForSharing(id),
  resolveTripSlug: (slug: string) => resolveTripSlug(slug),
  resolveTripAddress: (slug: string) => resolveTripAddress(slug),
}))
// Story 105: the metadata reads the public view for the day count; no database here.
vi.mock("@/lib/trip-page-server", () => ({ loadPublicTripPage: async () => null }))
// The page component pulls in the whole client trip page; only its metadata is under test.
vi.mock("@/components/trip-page-client", () => ({ TripPageClient: () => null }))

import { generateMetadata } from "@/app/event/[id]/layout"
import { generateMetadata as shortLinkMetadata } from "@/app/p/[slug]/page"

const ID = "3a365c3d-0824-4b88-9b1b-04b5043a848e"
const preview = (id = ID) => generateMetadata({ params: Promise.resolve({ id }) })

const first = <T,>(value: T | T[] | undefined | null): T | undefined =>
  Array.isArray(value) ? value[0] : value ?? undefined
const imageUrl = (image: unknown): string =>
  typeof image === "string" ? image : image instanceof URL ? image.href : String((image as { url: unknown })?.url ?? "")

beforeEach(() => {
  getPublicTripForSharing.mockReset()
  resolveTripSlug.mockReset()
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://tinerary.com")
})

describe("trip link preview", () => {
  // What the start flow makes: a title and stops, nothing else.
  it("has a title, og:title, og:description and og:image for a brand-new trip", async () => {
    getPublicTripForSharing.mockResolvedValue({
      id: ID,
      slug: "girls-night",
      title: "girls’ night",
      description: null,
      location: null,
      imageUrl: null,
      dateRange: null,
      listed: true,
    })
    const meta = await preview()

    expect(meta.title).toBe("girls’ night")
    expect(meta.openGraph?.title).toBe("girls’ night")
    expect(meta.openGraph?.description).toBeTruthy()
    expect(meta.description).toBe(meta.openGraph?.description)
    const image = imageUrl(first(meta.openGraph?.images))
    expect(image).toBe(`https://www.tinerary.com/api/og/trip/${ID}`)
    expect(meta.openGraph?.url).toBe("https://www.tinerary.com/p/girls-night")
    expect(meta.alternates?.canonical).toBe("https://www.tinerary.com/p/girls-night")
  })

  it("describes the trip by its dates, place and first stops, and uses the cover photo", async () => {
    getPublicTripForSharing.mockResolvedValue({
      id: ID,
      slug: "austin-in-a-weekend",
      title: "Austin in a weekend",
      description: "Two days, no car needed.",
      location: "Austin, TX",
      imageUrl: "https://cdn.example.com/cover.jpg",
      dateRange: "Apr 10 – 11, 2027",
      listed: true,
      stops: ["Coffee on South Congress", "Barton Springs", "Tacos", "A fourth stop"],
    })
    const meta = await preview()

    expect(meta.openGraph?.description).toBe(
      "Apr 10 – 11, 2027 · Austin, TX · Coffee on South Congress, Barton Springs, Tacos",
    )
    // Story 105: search engines get one sentence (lib/seo.ts); the chat preview keeps the dates.
    expect(meta.description).toBe("a trip in Austin, TX: Coffee on South Congress, Barton Springs and Tacos. steal this trip on tinerary.")
    expect((meta.twitter as { description?: string })?.description).toBe(meta.openGraph?.description)
    expect(imageUrl(first(meta.openGraph?.images))).toBe("https://cdn.example.com/cover.jpg")
    expect((meta.twitter as { card?: string })?.card).toBe("summary_large_image")
  })

  it("keeps the description to a preview-sized length", async () => {
    getPublicTripForSharing.mockResolvedValue({
      id: ID,
      slug: "long-one",
      title: "long one",
      description: "x".repeat(2000),
      location: null,
      imageUrl: null,
      dateRange: null,
      listed: true,
    })
    const meta = await preview()
    expect(String(meta.openGraph?.description).length).toBeLessThanOrEqual(300)
  })

  it("says nothing about a private or missing trip but 'a plan on tinerary' (story 105)", async () => {
    getPublicTripForSharing.mockResolvedValue(null)
    const meta = await preview()

    expect(meta.title).toEqual({ absolute: "a plan on tinerary" })
    expect(meta.openGraph?.title).toBe("a plan on tinerary")
    expect(meta.openGraph?.images).toBeUndefined()
    expect(meta.alternates?.canonical).toBe(`https://www.tinerary.com/event/${ID}`)
  })

  it("gives the short address the same preview, pointing at itself", async () => {
    resolveTripSlug.mockResolvedValue(ID)
    getPublicTripForSharing.mockResolvedValue({
      id: ID,
      slug: "austin-in-a-weekend",
      title: "Austin in a weekend",
      description: null,
      location: "Austin, TX",
      imageUrl: null,
      dateRange: null,
      listed: true,
    })
    const meta = await shortLinkMetadata({ params: Promise.resolve({ slug: "austin-in-a-weekend" }) })

    expect(resolveTripSlug).toHaveBeenCalledWith("austin-in-a-weekend")
    expect(meta.title).toBe("Austin in a weekend")
    expect(meta.openGraph?.url).toBe("https://www.tinerary.com/p/austin-in-a-weekend")
    expect(imageUrl(first(meta.openGraph?.images))).toBe(`https://www.tinerary.com/api/og/trip/${ID}`)
  })

  it("keeps a private trip's short address out of previews and search", async () => {
    resolveTripSlug.mockResolvedValue(ID)
    getPublicTripForSharing.mockResolvedValue(null)
    const meta = await shortLinkMetadata({ params: Promise.resolve({ slug: "secret-party" }) })

    expect(meta.title).toEqual({ absolute: "a plan on tinerary" })
    expect(JSON.stringify(meta)).not.toContain("secret party")
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(meta.alternates?.canonical).toBe("https://www.tinerary.com/p/secret-party")
  })

  it("does not index an address that leads nowhere", async () => {
    resolveTripSlug.mockResolvedValue(null)
    const meta = await shortLinkMetadata({ params: Promise.resolve({ slug: "nope" }) })
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})
