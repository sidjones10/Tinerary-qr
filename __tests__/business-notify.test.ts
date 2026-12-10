import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { BUSINESS_SOON_NOTE, NOTIFY_HINT, NOTIFY_LABEL, wantsBusinessNotice, withBusinessNotice } from "@/lib/business-notify"
import { PHASE_2_ENABLED } from "@/lib/phase2"

describe("business tab opt-in", () => {
  it("is off until someone turns it on", () => {
    for (const prefs of [null, undefined, {}, [], "yes", { notifyWhenReady: "true" }, { isBusinessMode: true }]) {
      expect(wantsBusinessNotice(prefs)).toBe(false)
    }
    expect(wantsBusinessNotice({ notifyWhenReady: true })).toBe(true)
  })

  it("turning it on keeps every other stored preference", () => {
    const before = { isBusinessMode: true, selectedType: "creator", selectedBusinessTier: "basic" }
    const after = withBusinessNotice(before, true, new Date("2026-12-10T12:00:00Z"))
    expect(after).toEqual({ ...before, notifyWhenReady: true, notifyAskedAt: "2026-12-10T12:00:00.000Z" })
    expect(before).not.toHaveProperty("notifyWhenReady")
  })

  it("turning it off records no and drops the date", () => {
    const after = withBusinessNotice({ selectedType: "creator", notifyWhenReady: true, notifyAskedAt: "x" }, false)
    expect(after).toEqual({ selectedType: "creator", notifyWhenReady: false })
  })

  it("starts from nothing when there are no stored preferences", () => {
    expect(wantsBusinessNotice(withBusinessNotice(null, true))).toBe(true)
  })

  it("copy is lowercase and names no price", () => {
    for (const copy of [BUSINESS_SOON_NOTE, NOTIFY_LABEL, NOTIFY_HINT]) {
      expect(copy).toBe(copy.toLowerCase())
      expect(copy).not.toMatch(/\$|\/mo|pricing/)
    }
  })
})

describe("business tab while paid plans are off", () => {
  const soon = readFileSync("components/business-coming-soon.tsx", "utf8")
  const tab = readFileSync("components/business-settings.tsx", "utf8")

  it("paid plans are off", () => expect(PHASE_2_ENABLED).toBe(false))

  it("the coming-soon view has no switch, price or pricing link", () => {
    expect(soon).not.toMatch(/Switch|\$\d|\/pricing|professional/i)
  })

  it("the tab shows only the coming-soon view when plans are off", () => {
    expect(tab).toContain("return PHASE_2_ENABLED ? <BusinessPlans /> : <BusinessComingSoon />")
  })
})
