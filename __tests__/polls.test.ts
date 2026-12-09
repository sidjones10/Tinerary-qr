import { describe, expect, it } from "vitest"
import { cleanOptions, followUpError, percent, pollDraftError, slugify, toCsv, voteLink, voteMessage } from "@/lib/polls"

const base = { question: "Which city first?", options: ["Dakar", "Lisbon"], opensAt: "2027-01-01T10:00", closesAt: "2027-01-08T10:00" }

describe("poll drafts", () => {
  it("accepts 2 to 5 options", () => {
    expect(pollDraftError(base)).toBeNull()
    expect(pollDraftError({ ...base, options: ["a", "b", "c", "d", "e"] })).toBeNull()
  })

  it("rejects fewer than 2 or more than 5", () => {
    expect(pollDraftError({ ...base, options: ["Dakar", " "] })).toMatch(/at least 2/)
    expect(pollDraftError({ ...base, options: ["Dakar", "dakar"] })).toMatch(/at least 2/)
    expect(pollDraftError({ ...base, options: ["a", "b", "c", "d", "e", "f"] })).toMatch(/at most 5/)
  })

  it("needs a question and a window that closes after it opens", () => {
    expect(pollDraftError({ ...base, question: " " })).toMatch(/question/)
    expect(pollDraftError({ ...base, closesAt: base.opensAt })).toMatch(/close after/)
    expect(pollDraftError({ ...base, opensAt: "" })).toMatch(/opens and closes/)
  })

  it("cleans option labels", () => {
    expect(cleanOptions([" Dakar ", "", "Lisbon", "DAKAR"])).toEqual(["Dakar", "Lisbon"])
  })
})

describe("closing a poll", () => {
  it("cannot close without the follow-up line", () => {
    expect(followUpError("")).toMatch(/can’t be closed without it/)
    expect(followUpError("   ")).not.toBeNull()
  })

  it("keeps the follow-up to one line", () => {
    expect(followUpError("We start with Dakar.\nAnd Lisbon.")).toMatch(/one line/)
    expect(followUpError("We start with Dakar.")).toBeNull()
  })
})

describe("poll helpers", () => {
  it("builds the signed vote link", () => {
    expect(voteLink("https://tinerary.app/", "first-city", "maya+1@example.com", "abc123")).toBe(
      "https://tinerary.app/poll/first-city/vote?e=maya%2B1%40example.com&s=abc123",
    )
  })

  it("makes a slug the database accepts", () => {
    expect(slugify("Which city first?")).toBe("which-city-first")
    expect(slugify("  Café — où ça?  ")).toBe("cafe-ou-ca")
    expect(slugify("Which city first?")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it("rounds percentages and survives zero votes", () => {
    expect(percent(1, 3)).toBe(33)
    expect(percent(0, 0)).toBe(0)
  })

  it("explains each vote result", () => {
    expect(voteMessage("already")).toMatch(/One vote per address/)
    expect(voteMessage("invalid")).toMatch(/isn’t valid/)
  })

  it("escapes CSV cells", () => {
    expect(toCsv([["email", "link"], ['a"b@x.co', "https://x"]])).toBe('"email","link"\n"a""b@x.co","https://x"')
  })
})
