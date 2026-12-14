import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import {
  ALERTS,
  countLabel,
  countText,
  DISCOVER,
  HEADER_COPY,
  headerName,
  HOME,
  isCurrent,
  MY_PROFILE,
  PROFILE_MENU,
  SIGNED_IN_LINKS,
  SIGNED_IN_MENU,
  signInItem,
} from "@/lib/app-nav"

const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    return statSync(join(root, path)).isDirectory() ? walk(path) : path.endsWith(".tsx") ? [path] : []
  })

describe("what the header lists", () => {
  it("menu: home, discover, explore, saved, alerts, then my profile and settings", () => {
    expect(SIGNED_IN_MENU.map((group) => group.map((item) => item.label))).toEqual([
      ["home", "discover", "explore", "saved", "alerts"],
      ["my profile", "settings"],
    ])
    expect(SIGNED_IN_MENU.flat().map((item) => item.href)).toEqual(["/", "/discover", "/explore", "/saved", "/notifications", "/profile", "/settings"])
  })

  it("desktop: home, discover, explore, saved beside the logo; my profile and settings under the name", () => {
    expect(SIGNED_IN_LINKS.map((item) => item.label)).toEqual(["home", "discover", "explore", "saved"])
    expect(PROFILE_MENU.map((item) => item.label)).toEqual(["my profile", "settings"])
  })

  it("signed out: sign in comes back to the page they were on", () => {
    expect(signInItem("/p/3-days-in-nyc").href).toBe("/auth?redirectTo=%2Fp%2F3-days-in-nyc")
    expect(signInItem("/").href).toBe("/auth")
    expect(signInItem("/auth").href).toBe("/auth")
  })

  it("marks the page they are on", () => {
    expect(isCurrent("/", HOME)).toBe(true)
    expect(isCurrent("/dashboard", HOME)).toBe(true)
    expect(isCurrent("/discover", HOME)).toBe(false)
    expect(isCurrent("/discover", DISCOVER)).toBe(true)
    expect(isCurrent("/notifications", ALERTS)).toBe(true)
    expect(isCurrent("/user/abc", MY_PROFILE, "abc")).toBe(true)
    expect(isCurrent("/user/abc", MY_PROFILE, "someone-else")).toBe(false)
  })

  it("counts unread alerts", () => {
    expect(countText(0)).toBe("")
    expect(countText(3)).toBe("3")
    expect(countText(250)).toBe("99+")
    expect(countLabel("menu", 0)).toBe("menu")
    expect(countLabel("menu", 3)).toBe("menu, 3 new alerts")
    expect(countLabel("menu", 1)).toBe("menu, 1 new alert")
    expect(countLabel("alerts", 3)).toBe("alerts, 3 new")
  })

  it("names the person as they typed it, never by email address", () => {
    expect(headerName("Riley Stone")).toBe("Riley")
    expect(headerName("", "riley.stone@example.com")).toBe("me")
    expect(headerName("riley@example.com")).toBe("me")
    expect(headerName(null, null)).toBe("me")
  })

  it("has the states from the file", () => {
    expect(HEADER_COPY.checking).toBe("checking if you’re signed in…")
    expect(HEADER_COPY.alertsEmptyTitle).toBe("nothing new")
    expect(Object.values(HEADER_COPY).join(" ")).not.toMatch(/\bplans?\b|itinerar/i)
  })
})

describe("the only header", () => {
  const header = read("components/app-header.tsx")

  it("has start something, a labelled menu button and sign out", () => {
    expect(header).toContain("<StartLink")
    expect(header).toContain('countLabel("menu", unread)')
    expect(header).toContain("sign out")
    expect(header).toContain("HEADER_COPY.checking")
  })

  it("has no bottom tab bar", () => {
    expect(header).not.toMatch(/\bfixed\b|bottom-0/)
  })

  it("replaced the old headers", () => {
    for (const file of ["components/site/site-header.tsx", "components/navbar.tsx", "components/mobile-nav.tsx", "components/sidebar.tsx", "components/notification-bell.tsx"]) {
      expect(existsSync(join(root, file)), file).toBe(false)
    }
    for (const file of [...walk("app"), ...walk("components")]) {
      expect(read(file), file).not.toMatch(/SiteHeader|<Navbar|MobileNav|NotificationBell/)
    }
  })

  it("is on the trip page, discover and profiles, which no longer draw their own logo", () => {
    for (const file of ["components/trip-page/trip-page-view.tsx", "components/discover/discover-page.tsx", "components/public-profile.tsx"]) {
      const source = read(file)
      expect(source, file).toContain("<AppHeader />")
      expect(source, file).not.toMatch(/brand-wordmark|aria-label="Tinerary home"/)
    }
  })
})
