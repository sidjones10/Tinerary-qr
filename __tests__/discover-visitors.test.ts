import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { visitorKind } from "@/lib/trip-page"
import { cameByShareLink, SHARE_PARAM, tripShareUrl, tripUrl } from "@/lib/trip-link"

/**
 * Story 83: a stranger from discover can steal, not answer.
 * "are you in?" is for people the plan was sent to, not for everyone who
 * finds a public plan.
 */
describe("who is asked “are you in?”", () => {
  const stranger = {
    isOwner: false,
    isPublic: true,
    hasInviteParam: false,
    isInvitee: false,
    cameByShareLink: false,
    answeredHere: false,
    answersOpen: true,
  }

  it("a stranger who found a public plan (discover, a profile, a search engine) is not asked", () => {
    expect(visitorKind(stranger)).toBe("visitor")
  })
  it("someone who opened the plan's own shared link is asked", () => {
    expect(visitorKind({ ...stranger, cameByShareLink: true })).toBe("invited")
  })
  it("someone signed in whom the owner added is asked, however they got there", () => {
    expect(visitorKind({ ...stranger, isInvitee: true })).toBe("invited")
  })
  it("an email invitation is still an invitation", () => {
    expect(visitorKind({ ...stranger, hasInviteParam: true })).toBe("invited")
  })
  it("someone who already answered on this device keeps their answer", () => {
    expect(visitorKind({ ...stranger, answeredHere: true })).toBe("invited")
  })
  it("a private plan is only ever reached by its link", () => {
    expect(visitorKind({ ...stranger, isPublic: false })).toBe("invited")
  })
  it("when the owner turns answers off, nobody is asked", () => {
    const off = { ...stranger, answersOpen: false }
    expect(visitorKind({ ...off, cameByShareLink: true })).toBe("visitor")
    expect(visitorKind({ ...off, isInvitee: true, hasInviteParam: true })).toBe("visitor")
    expect(visitorKind({ ...off, isPublic: false })).toBe("visitor")
    expect(visitorKind({ ...off, isOwner: true })).toBe("owner")
  })
})

describe("the shared link says it was shared", () => {
  const trip = { id: "a42dc7fe-4e09-4ee4-8310-834982d09e8d", slug: "austin-weekend" }
  it("copy link and add people hand out the link with the share mark", () => {
    expect(tripShareUrl(trip, "https://tinerary.com")).toBe(`https://tinerary.com/p/austin-weekend?${SHARE_PARAM}=1`)
  })
  it("discover and profile cards link without it", () => {
    expect(tripUrl(trip, "https://tinerary.com")).toBe("https://tinerary.com/p/austin-weekend")
  })
  it("reads the mark from the address", () => {
    expect(cameByShareLink(`?${SHARE_PARAM}=1`)).toBe(true)
    expect(cameByShareLink(`?utm_source=x&${SHARE_PARAM}=1`)).toBe(true)
    expect(cameByShareLink("")).toBe(false)
    expect(cameByShareLink("?ref=discover")).toBe(false)
  })
})

describe("where each link comes from", () => {
  const root = path.resolve(__dirname, "..")
  const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")

  it("the owner's copy link, the send screen, add people and home hand out the shared link", () => {
    expect(read("components/trip-page/trip-page-view.tsx")).toMatch(/tripShareUrl/)
    expect(read("lib/trip-share.ts")).toMatch(/tripShareUrl/)
    expect(read("components/share-dialog.tsx")).toMatch(/getShareTripUrl|tripShareUrl/)
    expect(read("components/home/signed-in-home.tsx")).toMatch(/tripShareUrl/)
  })
  it("discover cards and the discover feed never do", () => {
    expect(read("components/discover/discover-card.tsx")).not.toMatch(/tripShareUrl|SHARE_PARAM/)
    expect(read("components/discover/discover-feed.tsx")).not.toMatch(/tripShareUrl|SHARE_PARAM/)
    expect(read("components/public-profile.tsx")).not.toMatch(/tripShareUrl|SHARE_PARAM/)
  })
})
