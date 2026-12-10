import { describe, expect, it } from "vitest"
import {
  DELETE_NO,
  DELETE_YES,
  DELETED_LINE,
  answeredText,
  deleteAsk,
  deleteDraftAsk,
  deleteLabel,
  deleteOutcome,
  filesByBucket,
  stolenFromHref,
} from "@/lib/trip-delete"

describe("the delete confirm", () => {
  it("names the trip and says what happens", () => {
    const ask = deleteAsk("lake weekend", 3)
    expect(ask.title).toBe('delete "lake weekend"?')
    expect(ask.body).toBe("the link stops working for everyone. 3 people have answered.")
    expect(ask.undo).toBe("this can't be undone.")
  })

  it("counts one person, nobody, and waits while the count loads", () => {
    expect(answeredText(1)).toBe("1 person has answered.")
    expect(answeredText(0)).toBe("nobody has answered yet.")
    expect(deleteAsk("x", null).body).toBe("the link stops working for everyone.")
  })

  it("has a name even for an untitled one", () => {
    expect(deleteAsk("  ", 0).title).toBe('delete "untitled"?')
  })

  it("uses the same sheet for a draft, with no talk of answers or links", () => {
    const ask = deleteDraftAsk("friday dinner")
    expect(ask.title).toBe('delete "friday dinner"?')
    expect(ask.body).not.toMatch(/answered|link/)
    expect(ask.undo).toBe("this can't be undone.")
  })

  it("says trip or event, never anything else, all lowercase", () => {
    expect(deleteLabel("trip")).toBe("delete trip")
    expect(deleteLabel("event")).toBe("delete event")
    expect(deleteLabel(null)).toBe("delete trip")
    const words = [DELETE_YES, DELETE_NO, DELETED_LINE, deleteAsk("x", 2).body, deleteDraftAsk("x").body]
    expect(DELETE_YES).toBe("delete")
    expect(DELETE_NO).toBe("keep it")
    expect(DELETED_LINE).toBe("deleted.")
    for (const text of words) {
      expect(text).toBe(text.toLowerCase())
      expect(text).not.toMatch(/itinerary/)
    }
  })
})

describe("what the server answered", () => {
  it("treats a trip that is already gone as done", () => {
    expect(deleteOutcome(200)).toBe("deleted")
    expect(deleteOutcome(404)).toBe("gone")
  })

  it("tells someone who is not the owner, or not signed in, apart from a failure", () => {
    expect(deleteOutcome(403)).toBe("not-yours")
    expect(deleteOutcome(401)).toBe("not-yours")
    expect(deleteOutcome(500)).toBe("failed")
  })
})

describe("the stored files of a deleted trip", () => {
  it("groups them by bucket", () => {
    expect(
      filesByBucket([
        { bucket: "event-photos", path: "t1/a.jpg" },
        { bucket: "event-photos", path: "t1/b.jpg" },
        { bucket: "itinerary-images", path: "u1/cover%20one.jpg" },
      ]),
    ).toEqual({ "event-photos": ["t1/a.jpg", "t1/b.jpg"], "itinerary-images": ["u1/cover one.jpg"] })
  })

  it("drops anything that is not a plain bucket and path", () => {
    expect(filesByBucket(null)).toEqual({})
    expect(filesByBucket([{ bucket: "x" }, { path: "y" }, "z", { bucket: "b", path: "../other/file" }])).toEqual({})
  })
})

describe("the credit on a stolen copy", () => {
  it("links to the original while it is there", () => {
    expect(stolenFromHref({ source_id: "trip-1", author_id: "user-1" })).toBe("/event/trip-1")
  })

  it("links to the author's profile once the original is deleted", () => {
    expect(stolenFromHref({ source_id: null, author_id: "user-1" })).toBe("/user/user-1")
  })

  it("shows nothing when neither is known", () => {
    expect(stolenFromHref({ source_id: null, author_id: null })).toBeNull()
  })
})
