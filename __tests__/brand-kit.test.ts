import { readdirSync, readFileSync } from "fs"
import { join } from "path"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { BRAND_GRADIENT_USES, BRAND_INK, BRAND_ORANGE, BRAND_PINK, BRAND_TYPE_SCALE } from "@/lib/brand"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never),
}))

import { BrandAvatar, BrandButton, BrandCard, DayCard, SkeletonCard, SkeletonRegion, StopPill, TypeLabel } from "@/components/brand"

const ROOT = join(__dirname, "..")
const css = readFileSync(join(ROOT, "app/globals.css"), "utf8")
const token = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim()
const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node)
// createElement with children passed as arguments, for components whose props require them.
const el = createElement as (type: unknown, props: object | null, ...children: unknown[]) => ReactElement

describe("brand tokens", () => {
  it("lib/brand.ts mirrors the CSS colours", () => {
    expect(token("--brand-pink")).toBe(BRAND_PINK)
    expect(token("--brand-orange")).toBe(BRAND_ORANGE)
    expect(token("--brand-ink")).toBe(BRAND_INK)
  })

  it("lib/brand.ts mirrors the CSS type scale", () => {
    for (const [step, value] of Object.entries(BRAND_TYPE_SCALE)) {
      expect(parseFloat(token(`--brand-text-${step}`)!) * 16, step).toBe(value.size)
      expect(parseFloat(token(`--brand-leading-${step}`)!), step).toBe(value.lineHeight)
      if ("sizeMd" in value) expect(parseFloat(token(`--brand-text-${step}-md`)!) * 16, step).toBe(value.sizeMd)
    }
  })

  it("names the four places the gradient is allowed", () => {
    expect([...BRAND_GRADIENT_USES]).toEqual(["page header", "cover", "primary button", "selected state"])
  })
})

describe("shared components", () => {
  it("keeps the gradient out of working surfaces", () => {
    // Only the class names in the shared components matter here: nothing but
    // the primary button may reach for the gradient.
    const dir = join(ROOT, "components/brand")
    for (const file of readdirSync(dir)) {
      const source = readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "")
      const uses = source.match(/["'`\s](bg-brand|brand-selected|btn-brand)(?=["'`\s])/g) ?? []
      expect(uses.map((u) => u.trim().replace(/["'`]/g, "")), file).toEqual(file === "brand-button.tsx" ? ["btn-brand"] : [])
    }
  })

  it("gives the card its outline and shadow, and a ring when selected", () => {
    expect(html(createElement(BrandCard, null, "x"))).toBe('<div class="brand-card">x</div>')
    expect(html(createElement(BrandCard, { flat: true, as: "li" }, "x"))).toBe('<li class="brand-card-flat">x</li>')
    expect(html(createElement(BrandCard, { selected: true }, "x"))).toContain("brand-selected-ring")
  })

  it("renders primary and secondary pills, as a button or a link", () => {
    expect(html(el(BrandButton, null, "send it"))).toBe('<button type="button" class="btn-brand">send it</button>')
    expect(html(el(BrandButton, { variant: "secondary" }, "copy link"))).toContain('class="btn-brand-outline"')
    expect(html(el(BrandButton, { href: "/start" }, "start something"))).toBe('<a href="/start" class="btn-brand">start something</a>')
  })

  it("numbers a stop pill", () => {
    const out = html(el(StopPill, { number: 2 }, "river walk"))
    expect(out).toContain("brand-stop-pill")
    expect(out).toContain("brand-stop-number")
    expect(out).toContain(">2</span>")
    expect(out).toContain("river walk")
  })

  it("lists a day's stops in order and never invents a time", () => {
    const out = html(
      createElement(DayCard, {
        heading: "day 1",
        detail: "sat, feb 27",
        stops: [
          { id: "a", title: "tacos", time: "9:00 am", place: "the pearl" },
          { id: "b", title: "dinner" },
        ],
      }),
    )
    // The approved trip page's day card: outlined, offset shadow, tinted heading strip.
    expect(out).toContain("border-2 border-brand-ink")
    expect(out).toContain("shadow-[4px_4px_0_var(--brand-ink)]")
    expect(out).toMatch(/<h3[^>]*bg-brand-tint[^>]*><span>day 1<\/span>/)
    expect(out).toContain("9:00 am")
    expect(out).toContain("the pearl")
    expect(out.indexOf("tacos")).toBeLessThan(out.indexOf("dinner"))
    expect(out.match(/whitespace-nowrap/g)).toHaveLength(1) // "dinner" has no time
    expect(out.match(/as-typed break-words text-sm/g)).toHaveLength(1) // and no line under it
    expect(html(createElement(DayCard, { heading: "day 2", stops: [] }))).toContain("nothing planned yet")
  })

  it("labels the type with one of the two words", () => {
    expect(html(createElement(TypeLabel, { type: "trip" }))).toBe('<span class="brand-type-label">trip</span>')
    expect(html(createElement(TypeLabel, { type: "event", onCover: true }))).toContain("brand-type-label-on-cover")
  })

  it("shows a picture or an initial, hidden unless it stands alone", () => {
    expect(html(createElement(BrandAvatar, { name: "sam" }))).toMatch(/aria-hidden="true">s<\/span>/)
    expect(html(createElement(BrandAvatar, { name: "Sam", src: "/a.png" }))).toContain('<img src="/a.png" alt=""')
    expect(html(createElement(BrandAvatar, { name: "Sam", label: "Sam" }))).toContain('role="img" aria-label="Sam"')
  })

  it("announces a loading area once", () => {
    const out = html(el(SkeletonRegion, { label: "loading trips" }, createElement(SkeletonCard)))
    expect(out).toContain('role="status"')
    expect(out.match(/loading trips/g)).toHaveLength(1)
    expect(out).toContain("brand-skeleton")
  })
})
