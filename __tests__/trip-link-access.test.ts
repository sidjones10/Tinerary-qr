import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { closedProfile } from "@/lib/author-profile"
import { toDiscoverCard } from "@/lib/discover"
import { EVENT_PAGE_SELECT, loadTripRow } from "@/lib/event-load"
import {
  asksAboutDiscover,
  countOnDiscover,
  DISCOVER_LEAVE,
  DISCOVER_TAKE_OFF,
  discoverQuestion,
  PRIVATE_PROFILE_TITLE,
  toProfilePrivacy,
} from "@/lib/profile-privacy"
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

  it("drops the link on a discover card whose author's profile is closed", () => {
    const base = { id: ID, title: "t", author_id: "u1", author_name: "A" }
    expect(toDiscoverCard({ ...base, author_profile_open: false }).author.profileOpen).toBe(false)
    expect(toDiscoverCard({ ...base, author_profile_open: true }).author.profileOpen).toBe(true)
    // Before migration 102 the column is not there: the link stays as it was.
    expect(toDiscoverCard(base).author.profileOpen).toBe(true)
  })

  it("is rendered through madeByHref on the trip page and the card", () => {
    expect(read("components/trip-page/trip-page-view.tsx")).toContain("madeByHref(trip.user_id, trip.host_profile_open)")
    expect(read("components/discover/discover-card.tsx")).toContain("madeByHref(card.author.id, card.author.profileOpen)")
  })
})

describe("a profile that is not open", () => {
  it("is handed to the page with nothing but its id", () => {
    expect(closedProfile("u1")).toEqual({
      id: "u1", name: "", username: null, bio: null, city: null, avatarUrl: null, visible: false, auteur: null, cards: [],
    })
  })

  it("says so in lowercase", () => {
    expect(PRIVATE_PROFILE_TITLE).toBe("this profile is private")
    expect(read("components/public-profile.tsx")).toContain("PRIVATE_PROFILE_TITLE")
  })
})

describe("switching a profile away from public", () => {
  it("asks only when moving to followers-only or private with something on discover", () => {
    expect(asksAboutDiscover("public", "followers", 2)).toBe(true)
    expect(asksAboutDiscover("public", "private", 1)).toBe(true)
    expect(asksAboutDiscover("followers", "private", 1)).toBe(true)
    expect(asksAboutDiscover("public", "private", 0)).toBe(false)
    expect(asksAboutDiscover("private", "public", 3)).toBe(false)
    expect(asksAboutDiscover("followers", "followers", 3)).toBe(false)
  })

  it("words the question with the count and the right noun", () => {
    expect(discoverQuestion(3, 0)).toBe("3 of your trips are on discover. take them off?")
    expect(discoverQuestion(0, 2)).toBe("2 of your events are on discover. take them off?")
    expect(discoverQuestion(1, 1)).toBe("2 of your trips and events are on discover. take them off?")
    expect(discoverQuestion(1, 0)).toBe("1 of your trips is on discover. take it off?")
    expect(DISCOVER_TAKE_OFF).toBe("take them off")
    expect(DISCOVER_LEAVE).toBe("leave them")
  })

  it("counts trips and events apart, and reads an unknown setting as public", () => {
    expect(countOnDiscover([{ kind: "trip" }, { kind: "event" }, { kind: null }])).toEqual({ trips: 2, events: 1 })
    expect(toProfilePrivacy("followers")).toBe("followers")
    expect(toProfilePrivacy(undefined)).toBe("public")
  })

  it("takes trips off discover only on the take-off answer", () => {
    const source = read("components/privacy-settings.tsx")
    const update = source.indexOf(".update({ show_on_discover: false })")
    expect(update).toBeGreaterThan(-1)
    expect(source.slice(0, update)).toMatch(/if \(discover === "take-off"\) \{\s*const \{ error: discoverError \} = await supabase\s*\.from\("itineraries"\)\s*$/)
    expect(source.match(/show_on_discover: false/g)).toHaveLength(1)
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

  it("ships the logged-out matrix as a rollback-only SQL test", () => {
    const test = read("supabase/tests/trip_link_access.sql")
    expect(test).toContain("array['public', 'followers', 'private']")
    expect(test).toContain("array[v_link, v_discover]")
    expect(test).toContain("perform set_config('role', 'anon', true)")
  })
})
