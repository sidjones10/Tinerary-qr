import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { visitorKind } from "@/lib/trip-page"
import { tripShareUrl, tripUrl } from "@/lib/trip-link"

/**
 * Story 83: a stranger from discover can steal, not answer.
 * "are you in?" is for people the plan was sent to, not for everyone who
 * finds a public plan.
 */
describe("who is asked “are you in?”", () => {
  // Story 91: the database says who may answer (plan_access().can_answer):
  // the share link, an owner-added account, or an answer that counts.
  const stranger = { isOwner: false, canAnswer: false, answersOpen: true }

  it("a stranger who found a public plan (discover, a profile, a search engine) is not asked", () => {
    expect(visitorKind(stranger)).toBe("visitor")
  })
  it("someone the database lets answer is asked", () => {
    expect(visitorKind({ ...stranger, canAnswer: true })).toBe("invited")
  })
  it("when the owner turns answers off, nobody is asked", () => {
    const off = { ...stranger, answersOpen: false }
    expect(visitorKind({ ...off, canAnswer: true })).toBe("visitor")
    expect(visitorKind({ ...off, isOwner: true })).toBe("owner")
  })
})

describe("the shared link", () => {
  const trip = { id: "a42dc7fe-4e09-4ee4-8310-834982d09e8d", slug: "austin-weekend" }
  it("is the share link when the token is known", () => {
    expect(tripShareUrl({ ...trip, shareToken: "3f0c9a1b2c3d4e5f60718293a4b5c6d7" }, "https://tinerary.com")).toBe(
      "https://tinerary.com/p/3f0c9a1b2c3d4e5f60718293a4b5c6d7",
    )
  })
  it("story 91: without the token it is the plain readable address, never ?share=1", () => {
    expect(tripShareUrl(trip, "https://tinerary.com")).toBe("https://tinerary.com/p/austin-weekend")
    expect(tripUrl(trip, "https://tinerary.com")).toBe("https://tinerary.com/p/austin-weekend")
  })
  it("nothing in the site reads ?share=1 any more", () => {
    const root = path.resolve(__dirname, "..")
    for (const file of ["lib/trip-link.ts", "components/trip-page-client.tsx", "lib/trip-page.ts", "lib/invite-email.ts"]) {
      expect(fs.readFileSync(path.join(root, file), "utf8"), file).not.toMatch(/share=1|SHARE_PARAM|cameByShareLink/)
    }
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
    expect(read("components/discover/discover-card.tsx")).not.toMatch(/tripShareUrl/)
    expect(read("components/discover/discover-feed.tsx")).not.toMatch(/tripShareUrl/)
    expect(read("components/public-profile.tsx")).not.toMatch(/tripShareUrl/)
  })
})
