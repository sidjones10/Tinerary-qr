import { describe, expect, it } from "vitest"
import { DEFAULT_CONTENT, GLOSSARY_TERMS, WHY_TINERARY_KEY, glossaryHref, glossaryKey, issueLabel, paragraphs, withDefaults } from "@/lib/site-content"

describe("site content", () => {
  it("uses the table's copy when there is a row", () => {
    const out = withDefaults([WHY_TINERARY_KEY], [{ key: WHY_TINERARY_KEY, title: "Why", body: "Edited." }])
    expect(out[WHY_TINERARY_KEY].body).toBe("Edited.")
  })

  it("falls back to the default when the row is missing or blank", () => {
    expect(withDefaults([WHY_TINERARY_KEY], [])[WHY_TINERARY_KEY].body).toMatch(/^The plan never made it out of the group chat\./)
    expect(withDefaults([WHY_TINERARY_KEY], [{ key: WHY_TINERARY_KEY, title: "x", body: "  " }])[WHY_TINERARY_KEY].title).toBe("Why Tinerary")
    expect(withDefaults([WHY_TINERARY_KEY], null)[WHY_TINERARY_KEY].body).toMatch(/show up with a plan\.$/)
  })

  it("splits paragraphs on blank lines", () => {
    expect(paragraphs("One.\n\nTwo.\n \nThree.")).toEqual(["One.", "Two.", "Three."])
    expect(paragraphs("Just one.")).toEqual(["Just one."])
  })

  it("explains each term in one paragraph at a stable anchor", () => {
    for (const term of GLOSSARY_TERMS) {
      expect(glossaryHref(term)).toBe(`/about#${term}`)
      expect(paragraphs(DEFAULT_CONTENT[glossaryKey(term)].body)).toHaveLength(1)
    }
  })

  it("labels issues from the stored number", () => {
    expect(issueLabel(3)).toBe("Issue 3")
    expect(issueLabel(null)).toBeNull()
    expect(issueLabel(0)).toBeNull()
  })
})
