import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { toDiscoverCard } from "@/lib/discover"
import { EVENT_PAGE_SELECT, loadTripRow } from "@/lib/event-load"
import { fetchTripOwner, madeByHref, toTripOwner, TRIP_OWNER_FIELDS } from "@/lib/trip-owner"
import { toPublicTripPage } from "@/lib/trip-page-server"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")
const ID = "6bc43d57-f290-4e00-861b-efecc316f4a7"

describe("the owner of a trip, as the page may hold it", () => {
  it("keeps a name, a photo and whether the profile opens, and drops everything else", () => {
    const owner = toTripOwner([
      { name: " Winston Bishopp ", avatar_url: "https://x/a.jpg", profile_open: false, email: "w@x.y", phone: "1", bio: "b", username: "wb", id: "1" },
    ])
    expect(owner).toEqual({ name: "Winston Bishopp", avatar_url: "https://x/a.jpg", profile_open: false })
    expect(Object.keys(owner!).sort()).toEqual([...TRIP_OWNER_FIELDS].sort())
  })

  it("is nothing when the database answers with no row: a trip this viewer may not open", () => {
    expect(toTripOwner([])).toBeNull()
    expect(toTripOwner(null)).toBeNull()
  })

  it("asks trip_owner_card for it, and survives a failed read", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ name: "a", avatar_url: null, profile_open: true }], error: null })
    await expect(fetchTripOwner({ rpc }, ID)).resolves.toEqual({ name: "a", avatar_url: null, profile_open: true })
    expect(rpc).toHaveBeenCalledWith("trip_owner_card", { p_trip_id: ID })
    await expect(fetchTripOwner({ rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "x" } }) }, ID)).resolves.toBeNull()
    await expect(fetchTripOwner({ rpc: vi.fn().mockRejectedValue(new Error("down")) }, ID)).resolves.toBeNull()
  })
})

describe("the trip page never reads the owner's profile row", () => {
  it("has no profiles join in either trip read", () => {
    expect(EVENT_PAGE_SELECT).not.toContain("profiles")
    expect(read("lib/trip-page-server.ts")).not.toContain("profiles")
  })

  it("attaches the owner card to the trip row on the client", async () => {
    const row = { id: ID, title: "nyc" }
    const client = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }),
      rpc: vi.fn().mockResolvedValue({ data: [{ name: "a", avatar_url: null, profile_open: false, email: "no" }], error: null }),
    }
    const loaded = await loadTripRow(client, ID)
    expect(loaded.owner).toEqual({ name: "a", avatar_url: null, profile_open: false })
  })

  it("shows the name and photo on the server-rendered page whatever the profile setting", () => {
    const row = { id: ID, slug: "nyc", title: "NYC", kind: "trip", start_date: null, end_date: null, user_id: "u1" }
    for (const profile_open of [true, false]) {
      const trip = toPublicTripPage(row, [], { name: "Winston Bishopp", avatar_url: "a.jpg", profile_open })
      expect(trip.host_name).toBe("Winston Bishopp")
      expect(trip.host_avatar).toBe("a.jpg")
      expect(trip.host_profile_open).toBe(profile_open)
    }
  })
})

describe("made by", () => {
  it("links to the profile only when that profile is open", () => {
    expect(madeByHref("u1", true)).toBe("/user/u1")
    expect(madeByHref("u1", undefined)).toBe("/user/u1")
    expect(madeByHref("u1", false)).toBeNull()
    expect(madeByHref(null, true)).toBeNull()
  })

  it("is rendered through madeByHref on the trip page and the card", () => {
    expect(read("components/trip-page/trip-page-view.tsx")).toContain("madeByHref(trip.user_id, trip.host_profile_open)")
    expect(read("components/discover/discover-card.tsx")).toContain("madeByHref(card.author.id, card.author.profileOpen)")
  })
})

describe("the database side", () => {
  const migration = read("supabase/migrations/101_trip_link_ignores_profile_privacy.sql")

  it("removes the policy that tied a trip to its owner's profile", () => {
    expect(migration).toContain('drop policy if exists "Itineraries respect profile privacy" on public.itineraries')
  })

  it("returns a name, a photo and one yes/no from trip_owner_card, for viewable trips only", () => {
    expect(migration).toContain("returns table (name text, avatar_url text, profile_open boolean)")
    expect(migration).toMatch(/i\.is_public = true\s+or i\.user_id = auth\.uid\(\)/)
  })

  it("ships the logged-out checks as a rollback-only SQL test", () => {
    const test = read("supabase/tests/private_public.sql")
    expect(test).toContain("array['public', 'followers', 'private']")
    expect(test).toContain("perform set_config('role', 'anon', true)")
  })
})
