import { describe, expect, it } from "vitest"
import { buildCohostEmail } from "@/lib/cohost-email"
import { creditLine, creditMap, toPlanCohosts } from "@/lib/cohosts"

describe("the co-host email (story 118)", () => {
  const mail = buildCohostEmail({
    ownerName: "Sid <b>",
    trip: { id: "91919191-9191-4919-8919-919191919191", slug: "lake", title: "Lake & friends", shareToken: "3f0c9a1b2c3d4e5f60718293a4b5c6d7" },
    origin: "https://www.tinerary.com",
  })

  it("says who, in one line, and carries the plan's share link", () => {
    expect(mail.text).toContain("Sid <b> made you a co-host. sign in to edit.")
    expect(mail.html).toContain("Sid &lt;b&gt; made you a co-host. sign in to edit.")
    expect(mail.url).toBe("https://www.tinerary.com/p/3f0c9a1b2c3d4e5f60718293a4b5c6d7?cohost=1")
    expect(mail.subject).toBe("Sid <b> made you a co-host of Lake & friends")
  })
})

describe("the owner's list", () => {
  it("shows a username only when two people share a first name", () => {
    const list = toPlanCohosts({
      cohosts: [{ user_id: "a", first_name: "Maya", username: "maya_r", no_answer: true }],
      people: [{ user_id: "b", first_name: "maya", username: "mayab" }, { user_id: "c", first_name: "Jo", username: "jo" }],
      waiting: [{ id: "w", email: "x@y.test" }],
    })!
    expect(list.cohosts[0]).toMatchObject({ username: "maya_r", noAnswer: true })
    expect(list.people.map((p) => p.username)).toEqual(["mayab", null])
    expect(list.waiting).toEqual([{ id: "w", email: "x@y.test" }])
  })

  it("is nothing for anyone but the owner", () => expect(toPlanCohosts(null)).toBeNull())
})

describe("who added a stop", () => {
  const credits = creditMap([
    { activity_id: "a", added_by: "maya", edited_by: null },
    { activity_id: "b", added_by: null, edited_by: "jordan" },
    { activity_id: "c", added_by: "Maya", edited_by: "jordan" },
  ])

  it("says who added it, and who changed it", () => {
    expect(["a", "b", "c", "owner's"].map((id) => creditLine(credits[id]))).toEqual([
      "added by maya",
      "edited by jordan",
      "added by Maya · edited by jordan",
      null,
    ])
  })

  it("is nothing before the database has the function", () => {
    expect(creditMap(null)).toEqual({})
  })
})
