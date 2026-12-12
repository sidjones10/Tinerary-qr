/**
 * Story 93: the plans / photos switch has to do something. The pure rules:
 * when the switch shows, the order in photos view, when → is worth offering,
 * and which hints a device gets.
 */
import { describe, expect, it } from "vitest"
import {
  coverPercent,
  DEFAULT_PHOTOS_SWITCH_MIN_PERCENT,
  hasMoreSideways,
  orderForView,
  parseSwitchPercent,
  photosSwitchShown,
} from "@/lib/discover-view"
import { deviceInput, inputKindFor } from "@/hooks/use-input-kind"
import type { DiscoverCardData } from "@/lib/discover"

const card = (id: string, photos = 0): DiscoverCardData => ({
  id,
  slug: id,
  title: id,
  kind: "trip",
  startDate: null,
  endDate: null,
  dateTbd: true,
  location: "lisbon",
  imageUrl: null,
  author: { id: "u", name: "maya", avatarUrl: null },
  steals: 0,
  saves: 0,
  saved: false,
  stopCount: 3,
  firstStops: ["a", "b", "c"],
  coverMedia: Array.from({ length: photos }, (_, i) => ({ url: `/p${i}.jpg`, kind: "photo" as const })),
})

describe("the threshold setting", () => {
  it("defaults to a third", () => {
    expect(DEFAULT_PHOTOS_SWITCH_MIN_PERCENT).toBe(33)
    expect(parseSwitchPercent(null)).toBe(33)
    expect(parseSwitchPercent("")).toBe(33)
    expect(parseSwitchPercent("lots")).toBe(33)
  })
  it("reads a whole percent, clamped to 0..100", () => {
    expect(parseSwitchPercent("20")).toBe(20)
    expect(parseSwitchPercent(" 50% ")).toBe(50)
    expect(parseSwitchPercent(12.6)).toBe(13)
    expect(parseSwitchPercent("-4")).toBe(0)
    expect(parseSwitchPercent("140")).toBe(100)
  })
})

describe("when the switch shows", () => {
  const four = (withPhotos: number) => ["a", "b", "c", "d"].map((id, i) => card(id, i < withPhotos ? 2 : 0))
  it("counts the share of plans with cover photos", () => {
    expect(coverPercent([])).toBe(0)
    expect(coverPercent(four(1))).toBe(25)
    expect(coverPercent(four(2))).toBe(50)
  })
  it("hides the switch until a third of plans have photos", () => {
    expect(photosSwitchShown(four(0), 33)).toBe(false)
    expect(photosSwitchShown(four(1), 33)).toBe(false)
    expect(photosSwitchShown(four(2), 33)).toBe(true)
    // 1 of 3 is a third.
    expect(photosSwitchShown([card("a", 1), card("b"), card("c")], 33)).toBe(true)
  })
  it("0 shows it as soon as any plan has photos; never with none", () => {
    expect(photosSwitchShown(four(1), 0)).toBe(true)
    expect(photosSwitchShown(four(0), 0)).toBe(false)
    expect(photosSwitchShown([], 0)).toBe(false)
  })
  it("100 needs every plan", () => {
    expect(photosSwitchShown(four(3), 100)).toBe(false)
    expect(photosSwitchShown(four(4), 100)).toBe(true)
  })
})

describe("the order in each view", () => {
  const ranked = [card("a"), card("b", 3), card("c"), card("d", 1), card("e")]
  it("plans view keeps the ranked order", () => {
    expect(orderForView("plans", ranked).map((c) => c.id)).toEqual(["a", "b", "c", "d", "e"])
  })
  it("photos view: plans with a cover first, then the rest, each in ranked order", () => {
    expect(orderForView("photos", ranked).map((c) => c.id)).toEqual(["b", "d", "a", "c", "e"])
  })
  it("doesn't change the list it was given", () => {
    orderForView("photos", ranked)
    expect(ranked.map((c) => c.id)).toEqual(["a", "b", "c", "d", "e"])
  })
})

describe("→ is offered only where it does something", () => {
  it("a card with photo panels in photos view", () => {
    expect(hasMoreSideways("photos", card("a", 2), 0)).toBe(true)
    expect(hasMoreSideways("plans", card("a", 2), 0)).toBe(false)
  })
  it("a card with more plans for its place", () => {
    expect(hasMoreSideways("plans", card("a"), 2)).toBe(true)
    expect(hasMoreSideways("plans", card("a"), 0)).toBe(false)
  })
  it("no card, nothing", () => {
    expect(hasMoreSideways("photos", undefined, 3)).toBe(false)
  })
})

describe("which hints a device gets", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
  const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
  const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
  const MAC = IPAD

  it("phones and tablets are touch only, whatever they do", () => {
    expect(deviceInput({ userAgent: IPHONE, maxTouchPoints: 5, coarsePointer: true })).toBe("touch")
    expect(deviceInput({ userAgent: ANDROID_TABLET, maxTouchPoints: 10, coarsePointer: true })).toBe("touch")
    // iPadOS says "Macintosh"; it has a touch screen and no Mac does.
    expect(deviceInput({ userAgent: IPAD, maxTouchPoints: 5, coarsePointer: true })).toBe("touch")
    expect(deviceInput({ userAgent: WINDOWS, mobileHint: true, maxTouchPoints: 5, coarsePointer: true })).toBe("touch")
    expect(inputKindFor("touch", "keys")).toBe("touch")
  })
  it("a computer without a touch screen is keys only", () => {
    expect(deviceInput({ userAgent: WINDOWS, maxTouchPoints: 0, coarsePointer: false })).toBe("keys")
    expect(deviceInput({ userAgent: MAC, maxTouchPoints: 0, coarsePointer: false })).toBe("keys")
    expect(inputKindFor("keys", "touch")).toBe("keys")
  })
  it("a touch-screen computer has both: keys until the screen is touched", () => {
    expect(deviceInput({ userAgent: WINDOWS, maxTouchPoints: 10, coarsePointer: true })).toBe("both")
    expect(inputKindFor("both", null)).toBe("keys")
    expect(inputKindFor("both", "touch")).toBe("touch")
    expect(inputKindFor("both", "keys")).toBe("keys")
  })
})
