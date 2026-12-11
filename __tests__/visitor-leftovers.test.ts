import { readFileSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"

/**
 * Story 75: leftovers that confuse first-time visitors. The homepage speaks
 * the current words, the site reads as open, and the retired profile-privacy
 * notice is gone from every page.
 */
const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")
const landing = read("components/home-landing.tsx")

describe("story 75: homepage leftovers", () => {
  it("does not say \"get early access\" anywhere on the homepage", () => {
    expect(landing.toLowerCase()).not.toContain("early access")
  })

  it("makes \"start something\" the primary hero button", () => {
    const hero = landing.slice(landing.indexOf("── Hero"), landing.indexOf("── How it works"))
    expect(hero).toContain("<StartLink")
    expect(hero).toMatch(/<StartLink[^>]*className="btn-on-brand"/)
    // the first button in the hero is the start button
    expect(hero.indexOf("<StartLink")).toBeLessThan(hero.indexOf('href="/browse"'))
  })

  it("names events, in plain words, in the headline area", () => {
    const hero = landing.slice(landing.indexOf("── Hero"), landing.indexOf("── How it works"))
    expect(hero).toContain("trips and nights out")
  })

  it("shows the answers as i'm in / maybe / can't, not going / can't go", () => {
    expect(landing).not.toMatch(/>\s*Going\s*</)
    expect(landing.toLowerCase()).not.toContain("can&apos;t go")
    expect(landing.toLowerCase()).not.toContain("can't go")
    expect(landing).toContain("i&apos;m in")
    expect(landing).toMatch(/>\s*maybe\s*</)
    expect(landing).toMatch(/>\s*can&apos;t\s*</)
  })

  it("shows a /p/ link, never the old /event/ address", () => {
    expect(landing).not.toContain("tinerary.com/event/")
    expect(landing).toContain("tinerary.com/p/")
  })

  it("has no RSVP wording", () => {
    expect(landing).not.toMatch(/RSVP/)
  })
})

describe("story 75: the profile privacy notice is gone", () => {
  it("signed-in home no longer renders the notice", () => {
    expect(read("components/home/signed-in-home.tsx")).not.toContain("PrivateTripsPrompt")
  })

  it("no interface copy says profile privacy is gone", () => {
    expect(read("lib/private-trips-prompt.ts")).not.toContain("profile privacy is gone")
  })
})
