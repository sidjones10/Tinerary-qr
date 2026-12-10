import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createRedirectsToStart, safeReturnPath, START_HREF, startReturnPath } from "@/lib/start-flow"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

describe("/create hands over to /start", () => {
  it("redirects when there is no draft to open", () => {
    expect(createRedirectsToStart("/create", null)).toBe(true)
    expect(createRedirectsToStart("/create/", "")).toBe(true)
  })

  it("keeps opening an existing draft", () => {
    expect(createRedirectsToStart("/create", "3a365c3d-0824-4b88-9b1b-04b5043a848e")).toBe(false)
  })

  it("leaves other pages alone", () => {
    expect(createRedirectsToStart("/create-wizard", null)).toBe(false)
    expect(createRedirectsToStart("/creator", null)).toBe(false)
    expect(createRedirectsToStart("/start", null)).toBe(false)
  })
})

describe("where close goes", () => {
  it("goes back to the page the person was on", () => {
    expect(safeReturnPath("/dashboard")).toBe("/dashboard")
    expect(safeReturnPath("/user/abc?tab=drafts")).toBe("/user/abc?tab=drafts")
    expect(safeReturnPath("/")).toBe("/")
  })

  it("never loops back into the flow, sign-in or the old form", () => {
    for (const path of ["/start", "/start/plan?type=trip", "/auth?tab=signup", "/create", "/create?draftId=1"]) {
      expect(safeReturnPath(path)).toBeNull()
    }
  })

  it("never leaves the site", () => {
    for (const path of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null]) {
      expect(safeReturnPath(path)).toBeNull()
    }
  })

  it("falls back to home when nothing was remembered", () => {
    expect(startReturnPath()).toBe("/")
  })
})

describe("create entry points", () => {
  const ENTRY_FILES = [
    "components/home/signed-in-home.tsx",
    "components/app-header.tsx",
    "components/mobile-nav.tsx",
    "components/sidebar.tsx",
    "components/navbar.tsx",
    "components/hero-section.tsx",
    "components/onboarding-flow.tsx",
    "app/for-you/page.tsx",
    "app/user/[id]/page.tsx",
  ]

  it("start at /start", () => {
    expect(START_HREF).toBe("/start")
  })

  it("never link straight to the old form without a draft", () => {
    for (const file of ENTRY_FILES) {
      const source = read(file)
      expect(source, file).not.toMatch(/["'`]\/create["'`]/)
      expect(source, file).not.toMatch(/\/create\?draft=/)
    }
  })

  it("are labelled 'start something' in English", () => {
    const en = JSON.parse(read("public/locales/en/common.json"))
    expect(en.nav.create).toBe("start something")
    expect(en.feed.createNew).toBe("start something")
    expect(en.feed.createTrip).toBe("start something")
    for (const file of ENTRY_FILES) {
      expect(read(file), file).not.toMatch(/Create (Itinerary|New|Trip|Your First Itinerary)|Start Creating/)
    }
  })
})
