import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { TripAddress } from "@/lib/trip-share"

/**
 * Story 89: a link that was sent never dies. What /p/<address> renders for
 * each kind of address, and which link every share hands out.
 */

const ID = "3a365c3d-0824-4b88-9b1b-04b5043a848e"
const TOKEN = "3f0c9a1e5b7d4c2a8e6f0b1d2c3a4e5f"

const resolveTripAddress = vi.fn<(a: string) => Promise<TripAddress | null>>()
const isOnTrip = vi.fn<() => boolean>()
const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT ${to}`)
})
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND")
})

vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to), notFound: () => notFound() }))
vi.mock("@/lib/trip-share", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/trip-share")>()),
  resolveTripAddress: (a: string) => resolveTripAddress(a),
}))
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string) =>
      fn === "is_on_trip" ? { data: isOnTrip(), error: null } : { data: { name: "Dani", avatar_url: null, profile_open: true }, error: null },
  }),
}))
vi.mock("@/lib/trip-page-server", () => ({ loadPublicTripPage: async () => null }))
vi.mock("@/components/trip-page-client", () => ({ TripPageClient: () => null }))

import Page from "@/app/p/[slug]/page"
import { TripDeleted, TripPrivateNow } from "@/components/trip-not-found"
import { TripPageClient } from "@/components/trip-page-client"
import { tripShareUrl } from "@/lib/trip-link"
import { printQrUrl, printShortUrl } from "@/lib/print-link"
import { buildInviteEmail } from "@/lib/invite-email"

const open = (slug: string, search: Record<string, string> = {}) =>
  Page({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) }) as Promise<{ type: unknown; props: any }>

const found = (over: Partial<Extract<TripAddress, { found: true }>>): TripAddress => ({
  found: true,
  id: ID,
  kind: "legacy",
  deleted: false,
  slug: "the-crawl-de59",
  public: false,
  ...over,
})

beforeEach(() => {
  resolveTripAddress.mockReset()
  isOnTrip.mockReset().mockReturnValue(false)
  redirect.mockClear()
  notFound.mockClear()
})

describe("/p/<address>", () => {
  it("the share link opens the plan as the shared link, private or public", async () => {
    for (const isPublic of [false, true]) {
      resolveTripAddress.mockResolvedValue(found({ kind: "share", public: isPublic }))
      const el = await open(TOKEN)
      expect(el.type).toBe(TripPageClient)
      expect(el.props).toMatchObject({ id: ID, shareToken: TOKEN })
    }
  })

  it("a link sent before the update opens its private plan for anyone (/p/the-crawl)", async () => {
    resolveTripAddress.mockResolvedValue(found({ kind: "legacy", public: false, slug: "the-crawl" }))
    const el = await open("the-crawl")
    expect(el.type).toBe(TripPageClient)
    expect(el.props.id).toBe(ID)
    // Story 91: an old readable address is not a share link: the public view.
    expect(el.props.shareToken).toBeNull()
  })

  it("an old address of a public plan moves to its address today, query kept", async () => {
    resolveTripAddress.mockResolvedValue(found({ kind: "legacy", public: true, slug: "the-crawl-de59" }))
    await expect(open("the-crawl", { ref: "x" })).rejects.toThrow("REDIRECT /p/the-crawl-de59?ref=x")
  })

  it("a readable address of a private plan says private now, with the owner's name, to strangers", async () => {
    resolveTripAddress.mockResolvedValue(found({ kind: "readable", public: false, slug: "big-bend-road-trip" }))
    const el = await open("big-bend-road-trip")
    expect(el.type).toBe(TripPrivateNow)
    expect(el.props.ownerName).toBe("Dani")
  })

  it("but opens the plan for someone on it", async () => {
    isOnTrip.mockReturnValue(true)
    resolveTripAddress.mockResolvedValue(found({ kind: "readable", public: false, slug: "big-bend-road-trip" }))
    expect((await open("big-bend-road-trip")).type).toBe(TripPageClient)
  })

  it("a readable address of a public plan opens it", async () => {
    resolveTripAddress.mockResolvedValue(found({ kind: "readable", public: true, slug: "big-bend-road-trip" }))
    expect((await open("big-bend-road-trip")).type).toBe(TripPageClient)
  })

  it('says "deleted" only for a plan that was deleted', async () => {
    resolveTripAddress.mockResolvedValue(found({ deleted: true }))
    expect((await open("bday")).type).toBe(TripDeleted)
    resolveTripAddress.mockResolvedValue({ found: false })
    await expect(open("never-a-plan")).rejects.toThrow("NOT_FOUND")
    const notFoundCopy = readFileSync("components/trip-not-found.tsx", "utf8")
      .split("export function TripDeleted")[0]
      .replace(/\/\*[\s\S]*?\*\//g, "")
    expect(notFoundCopy).not.toMatch(/delet/i)
    expect(readFileSync("app/not-found.tsx", "utf8")).not.toMatch(/deleted/i)
  })
})

describe("the link every share hands out", () => {
  const trip = { id: ID, slug: "big-bend-road-trip", shareToken: TOKEN }

  it("copy link and add people give the share link, nothing else on it", () => {
    expect(tripShareUrl(trip, "https://tinerary.com")).toBe(`https://tinerary.com/p/${TOKEN}`)
  })

  it("print cards and their QR code carry the share link", () => {
    expect(printQrUrl(trip)).toBe(`https://tinerary.com/p/${TOKEN}`)
    expect(printShortUrl(trip)).toBe(`tinerary.com/p/${TOKEN}`)
  })

  it("an invitation email's answer buttons are the share link plus the answer", () => {
    const email = buildInviteEmail({ trip: { ...trip, title: "big bend" }, origin: "https://tinerary.com" })
    expect(email.html).toContain(`https://tinerary.com/p/${TOKEN}?rsvp=accept`)
    expect(email.html).not.toContain("&amp;rsvp")
  })

  it("every share button asks for the share token", () => {
    for (const file of [
      "components/add-people-sheet.tsx",
      "components/trip-page/trip-page-view.tsx",
      "components/home/signed-in-home.tsx",
      "components/share-dialog.tsx",
    ]) {
      expect(readFileSync(file, "utf8"), file).toMatch(/useShareToken\(/)
    }
    expect(readFileSync("components/start/plan-editor.tsx", "utf8")).toMatch(/fetchShareToken\(/)
    expect(readFileSync("app/itinerary/[id]/print/pocket-cards.tsx", "utf8")).toMatch(/trip_share_token/)
  })

  it("saving edits lands on /p/, never /event/", () => {
    const editor = readFileSync("components/start/plan-editor.tsx", "utf8")
    const save = editor.slice(editor.indexOf("const saveEdits"), editor.indexOf("// Back from making an account"))
    expect(save).not.toMatch(/router\.push\(`\/event\//)
    expect(save).toMatch(/tripPath\(/)
  })
})
