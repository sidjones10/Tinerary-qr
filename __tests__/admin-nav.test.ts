import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import { ADMIN_COPY, ADMIN_NAV, ADMIN_PAGES, currentAdminItem } from "@/lib/admin-nav"

const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path]
  })

/** Every admin route that has its own page, e.g. "/admin/users". Dynamic segments are sub-pages, not menu entries. */
const adminRoutes = walk("app/admin")
  .filter((file) => file.endsWith("/page.tsx"))
  .map((file) => file.replace(/^app/, "").replace(/\/page\.tsx$/, ""))
  .filter((route) => !route.includes("["))
  // Story 81 removes the messaging oversight page; it is left out of the menu.
  .filter((route) => route !== "/admin/messaging")
  .sort()

describe("story 82: the admin menu lists every admin page", () => {
  it("every admin page is in the menu exactly once", () => {
    const hrefs = ADMIN_PAGES.map((item) => item.href)
    for (const route of adminRoutes) expect(hrefs.filter((href) => href === route), route).toHaveLength(1)
  })

  it("every menu link goes to a page that exists", () => {
    for (const item of ADMIN_PAGES) expect(adminRoutes, item.href).toContain(item.href)
  })

  it("is grouped under a few plain headings, none of them a wall of links", () => {
    expect(ADMIN_NAV.map((group) => group.heading)).toEqual(["overview", "people", "trips and content", "email and alerts", "system"])
    for (const group of ADMIN_NAV) {
      expect(group.items.length).toBeGreaterThan(0)
      expect(group.items.length).toBeLessThanOrEqual(7)
    }
  })

  it("labels are plain lowercase words, unique, with no developer names", () => {
    const labels = ADMIN_PAGES.map((item) => item.label)
    expect(new Set(labels).size).toBe(labels.length)
    for (const label of [...labels, ...ADMIN_NAV.map((group) => group.heading)]) {
      expect(label).toBe(label.toLowerCase())
      expect(label).not.toMatch(/cron|itinerar|notifications-health/)
    }
  })

  it("knows which page the person is on, including sub-pages", () => {
    expect(currentAdminItem("/admin")?.label).toBe("dashboard")
    expect(currentAdminItem("/admin/")?.label).toBe("dashboard")
    expect(currentAdminItem("/admin/users")?.label).toBe("users")
    expect(currentAdminItem("/admin/users/abc")?.label).toBe("users")
    expect(currentAdminItem("/admin/user-reports")?.label).toBe("reported people")
    expect(currentAdminItem("/admin/reports")?.label).toBe("reported content")
    expect(currentAdminItem("/admin/unknown")).toBeUndefined()
    expect(currentAdminItem("/discover")).toBeUndefined()
  })
})

describe("story 82: every admin page shows where you are and the way out", () => {
  const layout = read("app/admin/layout.tsx")
  const bar = read("components/admin/admin-top-bar.tsx")
  const sidebar = read("components/admin/admin-sidebar.tsx")
  const list = read("components/admin/admin-nav-list.tsx")

  it("the admin layout puts the bar on every page", () => {
    expect(layout).toMatch(/<AdminTopBar\s*\/>/)
  })

  it("the bar says this is the admin area and links back to the site", () => {
    expect(ADMIN_COPY.area).toBe("admin area")
    expect(ADMIN_COPY.backToSite).toBe("back to the site")
    expect(ADMIN_COPY.backToSiteHref).toBe("/")
    expect(bar).toContain("ADMIN_COPY.area")
    expect(bar).toContain("ADMIN_COPY.backToSite")
    expect(bar).toMatch(/href=\{ADMIN_COPY\.backToSiteHref\}/)
  })

  it("the menu list carries the back link too, so it is in the phone menu and the desktop sidebar", () => {
    expect(list).toContain("ADMIN_COPY.backToSite")
    expect(list).toContain("ADMIN_NAV")
    expect(sidebar).toContain("<AdminNavList")
    expect(bar).toContain("<AdminNavList")
  })

  it("the phone menu is not blank: what opens in it is never hidden below desktop width", () => {
    // The old menu opened a sheet holding the desktop sidebar, which is `hidden lg:flex`, so it showed nothing.
    const sheet = bar.slice(bar.indexOf("<SheetContent"), bar.indexOf("</SheetContent>"))
    expect(sheet).toContain("<AdminNavList")
    expect(sheet).not.toContain("<AdminSidebar")
    expect(list.replace(/aria-hidden/g, "")).not.toMatch(/\bhidden\b/)
  })

  it("the menu is built from the one list, not a second copy", () => {
    expect(sidebar).not.toMatch(/navItems\s*=/)
    expect(list).not.toMatch(/href:\s*"\/admin/)
  })

  it("no admin page draws its own menu", () => {
    for (const file of walk("app/admin").filter((f) => f.endsWith(".tsx") && !f.endsWith("layout.tsx"))) {
      expect(read(file), file).not.toContain("<AdminSidebar")
    }
  })

  it("the bar's menu button has a label a screen reader can read", () => {
    expect(bar).toMatch(/aria-label=\{ADMIN_COPY\.openMenu\}/)
    expect(bar).toContain("SheetTitle")
  })
})

it("the admin pages still exist where the menu points", () => {
  for (const item of ADMIN_PAGES) {
    const file = item.href === "/admin" ? "app/admin/page.tsx" : `app${item.href}/page.tsx`
    expect(existsSync(join(root, file)), file).toBe(true)
  }
})
