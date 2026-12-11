import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { isFromEmail, needsName, NO_NAME, shownName, NAME_STEP } from "@/lib/display-name"
import { authorDisplayName } from "@/lib/author-profile"
import { headerName } from "@/lib/app-nav"
import { madeBy } from "@/lib/pocket-cards"
import { toDiscoverCard } from "@/lib/discover"

/** Story 70: a name is never built from an email address. */

describe("telling a typed name from one made out of an email", () => {
  it("spots the handle, the handle with an id on the end, and the address itself", () => {
    expect(isFromEmail("laurenmartinez0929", "laurenmartinez0929@gmail.com")).toBe(true)
    expect(isFromEmail("LaurenMartinez0929", "laurenmartinez0929@gmail.com")).toBe(true)
    expect(isFromEmail("qa-test-dani_cffaf7ad", "qa-test-dani@example.com")).toBe(true)
    expect(isFromEmail("sam@example.com", "sam@example.com")).toBe(true)
  })

  it("leaves a name the person typed alone", () => {
    expect(isFromEmail("Lauren", "laurenmartinez0929@gmail.com")).toBe(false)
    expect(isFromEmail("dani", "qa-test-dani@example.com")).toBe(false)
    expect(isFromEmail("qa-test-dani_friend", "qa-test-dani@example.com")).toBe(false)
    expect(isFromEmail("Sam", null)).toBe(false)
  })

  it("asks for a name when there is none, or it came from the email", () => {
    expect(needsName("", "sam@example.com")).toBe(true)
    expect(needsName(null, "sam@example.com")).toBe(true)
    expect(needsName("sam", "sam@example.com")).toBe(true)
    expect(needsName("Sam", "sam.w@example.com")).toBe(false)
  })

  it("asks one plain question", () => {
    expect(NAME_STEP.question).toBe("what should your friends call you?")
    for (const line of Object.values(NAME_STEP)) expect(line).toBe(line.toLowerCase())
  })
})

describe("what friends see until a name exists", () => {
  it("is \"someone\"", () => {
    expect(NO_NAME).toBe("someone")
    expect(shownName({ name: "", username: null })).toBe("someone")
    expect(shownName(null)).toBe("someone")
    expect(shownName({ name: "laurenmartinez0929@gmail.com" })).toBe("someone")
    expect(shownName({ name: "Maya Okafor" })).toBe("Maya Okafor")
    expect(authorDisplayName({ name: null, username: null })).toBe("someone")
  })

  it("on a card, \"made by someone\"", () => {
    expect(madeBy({ name: "", username: null })).toBe("made by someone")
    expect(madeBy({ name: "Maya Okafor" })).toBe("made by Maya")
  })

  it("on discover, \"someone\"", () => {
    const card = toDiscoverCard({ id: "t1", title: "tacos", kind: "event", author_name: null, author_username: null } as any)
    expect(card?.author.name).toBe("someone")
  })

  it("in the header, the person's own button never shows their email handle", () => {
    expect(headerName("", "riley.stone@example.com")).toBe("me")
    expect(headerName("riley@example.com")).toBe("me")
    expect(headerName("Riley Stone", "riley.stone@example.com")).toBe("Riley")
  })
})

/** Every source file the site is built from. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return entry === "node_modules" || entry.startsWith(".") ? [] : sources(path)
    return /\.(ts|tsx|mjs|js)$/.test(entry) ? [path] : []
  })
}

describe("nowhere in the code", () => {
  it("is a name or handle cut out of an email address", () => {
    const root = join(__dirname, "..")
    const offenders: string[] = []
    for (const dir of ["app", "components", "lib", "providers", "hooks", "utils", "backend"]) {
      let files: string[] = []
      try {
        files = sources(join(root, dir))
      } catch {
        continue
      }
      for (const file of files) {
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (/email[\w?.!]*\.split\(\s*["'`]@["'`]\s*\)/i.test(line)) offenders.push(`${file.slice(root.length + 1)}:${i + 1}: ${line.trim()}`)
          })
      }
    }
    expect(offenders).toEqual([])
  })

  it("nor in the database function that makes a profile", () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/113_no_names_from_email.sql"), "utf8")
    const make = sql.slice(sql.indexOf("FUNCTION public.handle_new_user"))
    expect(make).not.toMatch(/split_part\(\s*NEW\.email/i)
  })
})
