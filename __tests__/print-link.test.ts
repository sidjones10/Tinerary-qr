import { describe, expect, it } from "vitest"
import { parseShortLink, printQrUrl, printShortUrl } from "@/lib/print-link"

const ID = "1A2b3c4d-1111-4222-8333-444455556666"

describe("printed card links", () => {
  it("prints the short link on tinerary.com", () => {
    expect(printShortUrl({ id: ID, slug: "austin-weekend" })).toBe("tinerary.com/p/austin-weekend")
    expect(printShortUrl({ id: ID })).toBe("tinerary.com/i/1a2b3c4d")
  })

  it("points the QR code at the trip page on tinerary.com", () => {
    expect(printQrUrl({ id: ID, slug: "austin-weekend" })).toBe("https://tinerary.com/p/austin-weekend")
    expect(printQrUrl({ id: ID })).toBe(`https://tinerary.com/event/${ID}`)
  })

  it("resolves the printed short id to the ids that start with it", () => {
    expect(parseShortLink("1A2B3C4D")).toEqual({
      kind: "range",
      from: "1a2b3c4d-0000-0000-0000-000000000000",
      to: "1a2b3c4d-ffff-ffff-ffff-ffffffffffff",
    })
  })

  it("accepts a full id", () => {
    expect(parseShortLink(ID)).toEqual({ kind: "id", id: ID.toLowerCase() })
  })

  it("rejects anything else", () => {
    for (const bad of ["", "1a2b3c4", "1a2b3c4g", "1a2b3c4d5", "../admin", "%"]) {
      expect(parseShortLink(bad)).toBeNull()
    }
  })
})
