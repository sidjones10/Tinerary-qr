import { readdirSync, readFileSync, statSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import { tripNoun } from "@/lib/trip-type"

// Story 28: the thing people make is a "trip" or an "event". The word
// "itinerary" stays in table, route and variable names, never in UI copy.

const ROOT = join(__dirname, "..")
// Whole word only: "itineraryId" in an API error names a parameter, not the thing.
const WORD = /\bitinerar(y|ies)\b/i
// Story 105 (Sid, 13 Dec 2026): the one place the word is meant. The about
// page explains the name, and plan pages' search titles ("…: 3-day new
// orleans itinerary", lib/seo.ts) use the word people search for.
const MEANT = new Set(["tinerary, like itinerary without the i."])

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

/** Text a person can read: JSX text and string literals that are prose. */
function copyIn(line: string): string[] {
  const trimmed = line.trim()
  if (/^(\/\/|\*|\/\*|import )/.test(trimmed) || line.includes("console.")) return []
  const found: string[] = []
  // A line of JSX text on its own: words and punctuation, no code.
  if (/^[A-Za-z][^=(){};<>"]*$/.test(trimmed) && !/\/\/|\w\??: /.test(trimmed) && /[a-z] [a-z]/i.test(trimmed)) found.push(trimmed)
  // A one-word label on its own line, such as a tab name.
  if (/^[A-Z][a-z]+$/.test(trimmed)) found.push(trimmed)
  for (const m of line.matchAll(/>([^<>{}]+)</g)) found.push(m[1])
  for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)) {
    // Prose has a space between words; identifiers, paths, keys and queries do not read as copy.
    const text = m[2].replace(/\$\{[^}]*\}/g, "")
    if (/[a-z] [a-z]/i.test(text) && !/[_/=<>]|\bfkey\b|\(\w*\)/.test(text)) found.push(text)
  }
  return found
}

describe("one word for the thing", () => {
  it("names the type", () => {
    expect(tripNoun(true)).toBe("trip")
    expect(tripNoun(false)).toBe("event")
  })

  it("has no 'itinerary' in English, Spanish or French copy", () => {
    for (const locale of ["en", "es", "fr"]) {
      const file = readFileSync(join(ROOT, "public/locales", locale, "common.json"), "utf8")
      const values = JSON.stringify(Object.values(flatten(JSON.parse(file))))
      expect(values, locale).not.toMatch(/itin[eé]ra/i)
    }
  })

  it("spells the product name right in every locale", () => {
    for (const locale of ["en", "de", "es", "fr", "ja", "zh"]) {
      const file = readFileSync(join(ROOT, "public/locales", locale, "common.json"), "utf8")
      const values = JSON.stringify(Object.values(flatten(JSON.parse(file))))
      expect(values, locale).not.toMatch(/(?<![A-Za-z])Itinerary/)
    }
  })

  it("has no 'itinerary' in copy written in the code", () => {
    const hits: string[] = []
    for (const dir of ["app", "components", "lib", "hooks"]) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            for (const text of copyIn(line)) {
              if (WORD.test(text) && !MEANT.has(text.trim())) {
                hits.push(`${file.slice(ROOT.length + 1)}:${i + 1}: ${text.trim()}`)
              }
            }
          })
      }
    }
    expect(hits).toEqual([])
  })
})

function flatten(value: unknown, out: Record<string, string> = {}, prefix = ""): Record<string, string> {
  if (typeof value === "string") out[prefix] = value
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, out, `${prefix}.${k}`)
  }
  return out
}
