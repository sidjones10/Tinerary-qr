/**
 * Story 98: the homepage sells what the product does now.
 * The words, links, featured cards, images and footer, checked against the
 * pure helpers in lib/homepage.ts and the page's own source.
 */
import { readFileSync, statSync, existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  CARD_WIDTHS,
  DISCOVER_PATH,
  EXAMPLE_LINK,
  FEATURED_SIZES,
  HERO_PANEL_ALPHA,
  HERO_PHOTO,
  HOME_COPY,
  HOME_TITLE,
  MAX_IMAGE_BYTES,
  START_PATH,
  featuredCards,
  footerLinks,
  hasSessionCookie,
  heroTextContrast,
  shortLines,
  toFeaturedCard,
} from "@/lib/homepage"

const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")
const landing = () => read("components/home-landing.tsx")

const santorini = {
  position: 1,
  id: "11111111-1111-1111-1111-111111111111",
  slug: "santorini-the-caldera-and-the-port-below-it",
  title: "santorini, the caldera and the port below it",
  kind: "trip",
  location: "Santorini, Greece",
  share_precise_location: true,
  start_date: null,
  end_date: null,
  date_tbd: true,
  stop_count: 11,
  day_count: 3,
  author_name: "tinerary picks",
  author_username: "tinerarypicks",
  cover_url: "https://x.supabase.co/storage/v1/object/public/cover-media/1/cover.jpg",
  card_url: "https://x.supabase.co/storage/v1/object/public/cover-media/1/home-480.jpg",
  card_url_2x: "https://x.supabase.co/storage/v1/object/public/cover-media/1/home-960.jpg",
  card_width: 960,
  card_height: 1200,
}

describe("hero", () => {
  it("says what story 98 says, all lowercase", () => {
    expect(HOME_COPY.headline).toBe("your trip deserves to leave the group chat.")
    expect(HOME_COPY.sub).toBe("plan it, add your people, or steal a trip from someone who already went. free.")
    for (const text of Object.values(HOME_COPY).flat()) expect(text).toBe(String(text).toLowerCase())
  })

  it("has start something to /start and steal a trip to /discover", () => {
    expect(START_PATH).toBe("/start")
    expect(DISCOVER_PATH).toBe("/discover")
    const src = landing()
    expect(src).toContain("HOME_COPY.start")
    expect(src).toContain("HOME_COPY.steal")
  })

  it("has no get early access anywhere on the page", () => {
    expect(landing().toLowerCase()).not.toContain("early access")
    expect(landing()).not.toContain("early-access")
  })

  it("keeps the words on the phone photo at WCAG AA", () => {
    expect(heroTextContrast(HERO_PANEL_ALPHA)).toBeGreaterThanOrEqual(4.5)
    expect(landing()).toContain("HERO_PANEL_ALPHA")
  })

  it("loads the hero photo first, the phone one on phones and the card on desktop", () => {
    const src = landing()
    expect(src).toMatch(/fetchPriority="high"/)
    expect(src).toContain("HERO_PHOTO.phone")
    expect(src).toContain("HERO_PHOTO.desktop")
    expect(read("app/page.tsx")).toMatch(/preload\(/)
  })
})

describe("featured trips", () => {
  it("makes a card with the cover, title, place, length, made by and steal this trip", () => {
    const card = toFeaturedCard(santorini)!
    expect(card.title).toBe("santorini, the caldera and the port below it")
    expect(card.place).toBe("Santorini, Greece")
    expect(card.length).toBe("3 days · 11 stops")
    expect(card.madeBy).toBe("made by tinerary picks")
    expect(card.href).toBe("/p/santorini-the-caldera-and-the-port-below-it")
    expect(card.stealHref).toBe(`/steal/${santorini.id}`)
    expect(card.image.src).toBe(santorini.card_url)
    expect(card.image.srcSet).toBe(`${santorini.card_url} 480w, ${santorini.card_url_2x} 960w`)
    expect(card.image.alt).toContain("Santorini, Greece")
    expect([card.image.width, card.image.height]).toEqual([960, 1200])
  })

  it("keeps a title exactly as typed", () => {
    expect(toFeaturedCard({ ...santorini, title: "NYE in Mexico City!!" })!.title).toBe("NYE in Mexico City!!")
  })

  it("never shows a plan without a photo, a place or a title, and never a placeholder", () => {
    expect(toFeaturedCard({ ...santorini, card_url: null, card_url_2x: null, cover_url: null })).toBeNull()
    expect(toFeaturedCard({ ...santorini, location: "" })).toBeNull()
    expect(toFeaturedCard({ ...santorini, title: " " })).toBeNull()
    expect(landing()).not.toMatch(/picking the first trips/i)
  })

  it("shows up to three, in Sid's order, and only what there is", () => {
    const rows = [3, 1, 4, 2].map((position) => ({ ...santorini, id: String(position), position }))
    expect(featuredCards(rows).map((c) => c.id)).toEqual(["1", "2", "3"])
    expect(featuredCards([santorini])).toHaveLength(1)
    expect(featuredCards([])).toEqual([])
  })

  it("uses the cover when the homepage copies aren't made yet", () => {
    const card = toFeaturedCard({ ...santorini, card_url: null, card_url_2x: null })!
    expect(card.image.src).toBe(santorini.cover_url)
    expect(card.image.srcSet).toBeNull()
  })

  it("comes before why tinerary and how it works", () => {
    const src = landing()
    const featured = src.indexOf("<FeaturedTrips")
    const why = src.indexOf("<WhyTinerary")
    const how = src.indexOf("<HowItWorks")
    expect(featured).toBeGreaterThan(-1)
    expect(featured).toBeLessThan(why)
    expect(why).toBeLessThan(how)
  })

  it("sizes card photos for the width they're shown at", () => {
    expect(CARD_WIDTHS).toEqual([480, 960])
    expect(FEATURED_SIZES).toContain("100vw")
    expect(landing()).toContain("FEATURED_SIZES")
    expect(landing()).toMatch(/loading="lazy"/)
  })
})

describe("why tinerary", () => {
  it("is broken into short lines, as typed", () => {
    expect(
      shortLines("The plan never made it out of the group chat. You booked the flight. Steal a trip from someone who's already been, and show up with a plan."),
    ).toEqual([
      "The plan never made it out of the group chat.",
      "You booked the flight.",
      "Steal a trip from someone who's already been, and show up with a plan.",
    ])
  })

  it("is followed by a steal a trip button", () => {
    const src = read("components/why-tinerary.tsx")
    expect(src).toContain("shortLines")
    expect(src).toContain("HOME_COPY.steal")
  })
})

describe("how it works", () => {
  it("has the three steps, each one link", () => {
    expect(HOME_COPY.step1).toBe("start a trip or a night out")
    expect(HOME_COPY.step2).toBe("add your people")
    expect(HOME_COPY.step2Text).toBe("no sign-up. just a first name.")
    expect(HOME_COPY.step3).toBe("or steal one")
    expect(EXAMPLE_LINK).toBe("tinerary.com/p/…")
    const src = landing()
    expect(src).toContain("EXAMPLE_LINK")
  })

  it("answers read i'm in, maybe, can't, with no rsvp and no /event/ link", () => {
    expect(HOME_COPY.answers).toEqual(["i'm in", "maybe", "can't"])
    const src = landing().toLowerCase()
    expect(src).not.toContain("rsvp")
    expect(src).not.toContain("/event/")
    expect(src).not.toMatch(/>\s*going\s*</)
    expect(src).not.toContain("can&apos;t go")
  })

  it("draws nothing that looks like an input", () => {
    const src = landing()
    expect(src).not.toContain("function Field(")
    expect(src).not.toContain("CopyTripLinkButton")
  })
})

describe("bottom and footer", () => {
  it("keeps the email box only as get new trips by email, below the button", () => {
    const src = landing()
    expect(HOME_COPY.emailLabel).toBe("get new trips by email")
    const button = src.lastIndexOf("HOME_COPY.start")
    const email = src.indexOf("HOME_COPY.emailLabel")
    expect(email).toBeGreaterThan(button)
  })

  it("links discover, explore, about, terms, privacy, instagram, tiktok and a contact address", () => {
    const links = footerLinks({ instagram: "https://www.instagram.com/x", tiktok: "https://www.tiktok.com/@x", contact: "hi@tinerary.com" })
    expect(links.map((l) => l.label)).toEqual(["discover", "explore", "places", "about", "terms", "privacy", "instagram", "tiktok", "hi@tinerary.com"])
    expect(links.at(-1)!.href).toBe("mailto:hi@tinerary.com")
  })

  it("leaves out an account that isn't set rather than linking somewhere made up", () => {
    const labels = footerLinks({ instagram: "", tiktok: "", contact: "hi@tinerary.com" }).map((l) => l.label)
    expect(labels).not.toContain("instagram")
    expect(labels).not.toContain("tiktok")
  })

  it("drops auteurs, journal and press from the footer, but keeps the pages", () => {
    const footer = read("components/site/site-footer.tsx")
    for (const page of ["auteurs", "journal", "press"]) {
      expect(footer).not.toContain(`/${page}"`)
      expect(existsSync(join(root, `app/${page}/page.tsx`))).toBe(true)
    }
    expect(footer).toContain("footerLinks")
  })
})

describe("images", () => {
  const files = [
    ...HERO_PHOTO.phone.srcSet.split(", ").map((s) => s.split(" ")[0]),
    ...HERO_PHOTO.desktop.srcSet.split(", ").map((s) => s.split(" ")[0]),
  ]

  it("are every one under 300 KB", () => {
    for (const file of files) expect(statSync(join(root, "public", file)).size, file).toBeLessThan(MAX_IMAGE_BYTES)
  })

  it("have alt text that names the place", () => {
    expect(HERO_PHOTO.alt).toMatch(/santorini/)
  })

  it("reserve their size so the page doesn't jump", () => {
    const src = landing()
    expect(src).toMatch(/width=\{[^}]+\}/)
    expect(src).toMatch(/height=\{[^}]+\}/)
  })
})

describe("page title, preview and who sees it", () => {
  it("has the title from story 98", () => {
    expect(HOME_TITLE).toBe("tinerary: plan a trip, add your people, or steal one")
    expect(read("app/page.tsx")).toContain("HOME_TITLE")
  })

  it("previews with the first featured plan's cover", () => {
    expect(read("app/page.tsx")).toContain("/api/og/home")
    expect(read("app/api/og/home/route.tsx")).toContain("homepage_featured")
  })

  it("sends signed-in visitors to their home", () => {
    const gate = read("components/home/home-gate.tsx")
    expect(gate).toContain("SignedInHome")
    expect(hasSessionCookie(["sb-uilywpdnftgdwqvvtfko-auth-token"])).toBe(true)
    expect(hasSessionCookie(["sb-uilywpdnftgdwqvvtfko-auth-token.0", "theme"])).toBe(true)
    expect(hasSessionCookie(["theme", "consent"])).toBe(false)
  })
})

describe("admin: featured on homepage", () => {
  it("takes a plan's id or any of its links", async () => {
    const { planRefFromInput } = await import("@/lib/homepage")
    const id = "8da6948c-0a69-4701-a643-ac96d6f96b57"
    expect(planRefFromInput(id)).toEqual({ id })
    expect(planRefFromInput(`https://tinerary.com/event/${id}`)).toEqual({ id })
    expect(planRefFromInput(`https://tinerary.com/p/Thailand-On-A-Backpacker-Budget?x=1`)).toEqual({ address: "thailand-on-a-backpacker-budget" })
    expect(planRefFromInput("tinerary.com/p/abc123")).toEqual({ address: "abc123" })
    expect(planRefFromInput("hello")).toBeNull()
  })

  it("is a page in admin, saved through a route that checks every rule", () => {
    expect(read("lib/admin-nav.ts")).toContain("/admin/homepage")
    const route = read("app/api/admin/homepage-featured/route.ts")
    expect(route).toContain("requireAdmin")
    expect(route).toContain("homepage_feature_problems")
    expect(route).toContain("logAdminAction")
  })

  it("makes homepage copies of a cover under 300 KB", () => {
    const route = read("app/api/admin/homepage-featured/image/route.ts")
    expect(route).toContain("MAX_IMAGE_BYTES")
    expect(read("app/admin/homepage/page.tsx")).toContain("CARD_WIDTHS")
  })
})
