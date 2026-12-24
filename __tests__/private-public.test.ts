import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { profileListing } from "@/lib/author-profile"
import { draftFromRow, rowFromDraft } from "@/lib/draft-store"
import { countMigrated, PRIVATE_TRIPS_NO, PRIVATE_TRIPS_YES, privateTripsQuestion } from "@/lib/private-trips-prompt"
import {
  MAKE_PUBLIC_WARNING,
  draftFromStarter,
  needsPublicConfirm,
  readySummary,
  toVisibility,
  VISIBILITY_COPY,
  visibilityNote,
} from "@/lib/start-flow"
import { NOINDEX } from "@/lib/trip-metadata"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

describe("two settings: private and public", () => {
  it("words them as the create flow does", () => {
    expect(`${VISIBILITY_COPY.private.title}. ${VISIBILITY_COPY.private.detail}`).toBe("private. only people with the link can see it.")
    expect(`${VISIBILITY_COPY.public.title}. ${VISIBILITY_COPY.public.detail}`).toBe("public. anyone can find it on discover and steal it.")
  })

  // Story 62 reversed this: new plans start public (see public-by-default.test.ts).
  it("starts a new trip or event private only when asked to", () => {
    expect(draftFromStarter("trip", null, "private").visibility).toBe("private")
    expect(draftFromStarter("plan", null, "private").visibility).toBe("private")
  })

  it("reads the old names, and anything unknown as private", () => {
    expect(toVisibility("discover")).toBe("public")
    expect(toVisibility("public")).toBe("public")
    expect(toVisibility("link")).toBe("private")
    expect(toVisibility("private")).toBe("private")
    expect(toVisibility(undefined)).toBe("private")
  })

  it("stores private as off discover and public as on it", () => {
    const draft = draftFromStarter("trip", null)
    expect((rowFromDraft({ ...draft, visibility: "private" }, null).content as any).show_on_discover).toBe(false)
    expect((rowFromDraft({ ...draft, visibility: "public" }, null).content as any).show_on_discover).toBe(true)
  })

  it("opens a stored draft as public only when it was explicitly put on discover", () => {
    const base = { id: "d", title: "t", content: {} as Record<string, unknown> }
    expect(draftFromRow({ ...base, content: { show_on_discover: true } }).visibility).toBe("public")
    expect(draftFromRow({ ...base, content: { show_on_discover: false } }).visibility).toBe("private")
    expect(draftFromRow(base).visibility).toBe("private")
  })

  it("uses the two words everywhere a setting is named", () => {
    expect(readySummary({ ...draftFromStarter("trip", null), visibility: "public" })).toMatch(/· public$/)
    expect(readySummary(draftFromStarter("trip", null, "private"))).toMatch(/· private$/)
    expect(visibilityNote("private")).toContain("private")
    for (const file of ["components/start/plan-editor.tsx", "components/start/link-ready.tsx", "lib/start-flow.ts", "lib/alerts.ts", "lib/trip-extras.ts"]) {
      const source = read(file)
      expect(source).not.toContain("only people with the link can see this")
      expect(source).not.toContain("show on discover")
      expect(source).not.toContain("link only")
    }
  })
})

describe("changing the setting", () => {
  it("asks once on the way to public, and never on the way to private", () => {
    expect(needsPublicConfirm("private", "public")).toBe(true)
    expect(needsPublicConfirm(null, "public")).toBe(true)
    expect(needsPublicConfirm("public", "private")).toBe(false)
    expect(needsPublicConfirm("public", "public")).toBe(false)
    expect(needsPublicConfirm(null, "private")).toBe(false)
  })

  it("says strangers will be able to see and steal it", () => {
    expect(MAKE_PUBLIC_WARNING).toContain("strangers")
    expect(MAKE_PUBLIC_WARNING).toContain("steal")
    expect(read("components/start/plan-editor.tsx")).toContain("needsPublicConfirm(value, next)")
  })
})

describe("what a profile lists", () => {
  const rows = [
    { id: "pub", show_on_discover: true },
    { id: "priv", show_on_discover: false },
    { id: "old", show_on_discover: null },
  ]

  it("shows everyone the public ones only", () => {
    expect(profileListing(rows, false)).toEqual({ ids: ["pub"], privateIds: [] })
  })

  it("shows the owner their private ones too, marked to be labelled", () => {
    expect(profileListing(rows, true)).toEqual({ ids: ["pub", "priv", "old"], privateIds: ["priv", "old"] })
    expect(read("components/public-profile.tsx")).toContain('profile.privateIds.includes(card.id) ? "private"')
  })

  it("never asks the database for someone else's private trips", () => {
    expect(read("lib/author-profile.ts")).toContain('isOwner ? query : query.eq("show_on_discover", true)')
  })
})

describe("a private trip is in no list", () => {
  const lists = [
    "app/api/itineraries/featured/route.ts",
    "app/for-you/page.tsx",
    "components/member-profile-legacy.tsx",
    "lib/featured-trips.ts",
    "lib/discovery-algorithm.ts",
    "lib/season-data.ts",
    "lib/creator-service.ts",
    "lib/itinerary-service.ts",
    "lib/discover-data.ts",
    "lib/search-service.ts",
    "lib/feed-service.ts",
    "lib/activity-service.ts",
  ]

  it.each(lists)("%s lists public trips only", (file) => {
    const source = read(file)
    const shared = source.match(/\.eq\("is_public", true\)/g) ?? []
    const listed = source.match(/\.eq\("is_public", true\)\.eq\("show_on_discover", true\)/g) ?? []
    expect(shared.length).toBeGreaterThan(0)
    expect(listed.length).toBe(shared.length)
  })

  it("is kept out of search engines; its link preview says only 'a plan on tinerary' (story 105)", () => {
    expect(NOINDEX).toEqual({ index: false, follow: false })
    const source = read("lib/trip-metadata.ts")
    expect(source).toContain("if (!trip || !trip.listed) return privatePlan(")
    expect(read("lib/trip-share.ts")).toContain("listed: data.show_on_discover === true")
  })

  it("the sitemap lists only what discover lists (story 105)", () => {
    expect(read("lib/seo-data.ts")).toContain('rpc("discover_cards"')
    expect(read("app/sitemap.ts")).toContain("indexablePlans(")
  })
})

describe("the profile-level setting is gone", () => {
  it("is no longer offered in settings, and what was stored is written back untouched", () => {
    const source = read("components/privacy-settings.tsx")
    expect(source).not.toContain("RadioGroup")
    expect(source).not.toContain("settings.privacy.followersOnly")
    expect(source).toContain("...(profilePrivacy ? { profilePrivacy } : {})")
  })

  it("no longer closes a profile page", () => {
    const source = read("lib/author-profile.ts")
    expect(source).not.toContain("can_view_profile")
    expect(source).not.toContain("get_profile_privacy")
    expect(read("components/public-profile.tsx")).not.toContain("this profile is private")
  })
})

describe("the one-time question for trips that were made private", () => {
  it("words it with the count", () => {
    expect(privateTripsQuestion({ trips: 9, events: 0 })).toBe("9 of your trips are private. make them public?")
    expect(privateTripsQuestion({ trips: 0, events: 2 })).toBe("2 of your events are private. make them public?")
    expect(privateTripsQuestion({ trips: 1, events: 1 })).toBe("2 of your trips and events are private. make them public?")
    expect(privateTripsQuestion({ trips: 1, events: 0 })).toBe("1 of your trips is private. make it public?")
    expect(PRIVATE_TRIPS_YES).toBe("make them public")
    expect(PRIVATE_TRIPS_NO).toBe("keep them private")
  })

  it("counts trips and events apart", () => {
    expect(countMigrated([{ kind: "trip" }, { kind: "event" }, { kind: null }])).toEqual({ trips: 2, events: 1 })
  })
})

describe("the migration", () => {
  const sql = read("supabase/migrations/102_private_public.sql")

  it("makes new trips private by default", () => {
    expect(sql).toContain("alter column show_on_discover set default false")
  })

  it("records each trip before making it private, and only for non-public profiles", () => {
    const record = sql.indexOf("insert into public.trip_visibility_migration")
    const change = sql.indexOf("update public.itineraries i\nset show_on_discover = false")
    expect(record).toBeGreaterThan(-1)
    expect(change).toBeGreaterThan(record)
    expect(sql).toContain("in ('followers', 'private')")
    expect(sql).toContain("from public.trip_visibility_migration m\nwhere m.itinerary_id = i.id")
  })

  it("lists discover newest first, public only, with at least one stop, and no ranking", () => {
    expect(sql).toMatch(/i\.is_public\s+and i\.show_on_discover/)
    expect(sql).toContain("coalesce(st.stop_count, 0) >= 1")
    expect(sql).toContain("i.created_at desc")
    const fn = sql.slice(sql.indexOf("create or replace function public.discover_cards"))
    expect(fn).not.toContain("trending_score")
    expect(fn).not.toContain("is_featured")
    expect(fn).not.toContain("can_view_profile")
  })
})
