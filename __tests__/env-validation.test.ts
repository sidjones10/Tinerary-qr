import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { validateEnv } from "@/lib/env-validation"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("environment validation", () => {
  it("returns the variables when they are set, without logging", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon")
    vi.stubGlobal("window", {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

    expect(validateEnv().NEXT_PUBLIC_SUPABASE_URL).toBe("https://example.supabase.co")
    expect(error).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it("throws on the server when a required variable is missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon")
    expect(() => validateEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/)
  })

  it("logs once in the browser when a required variable is really missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon")
    vi.stubGlobal("window", {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})

    expect(validateEnv().NEXT_PUBLIC_SUPABASE_URL).toBe("")
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0][0])).toContain("NEXT_PUBLIC_SUPABASE_URL")
  })

  // The browser bundle only receives variables that are read by their literal
  // name. A computed lookup is always undefined there, which is how this file
  // came to report set variables as missing on every page load.
  it("never reads process.env by a computed name", () => {
    const source = readFileSync(join(process.cwd(), "lib/env-validation.ts"), "utf8")
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    expect(code).not.toMatch(/process\.env\s*\[/)
  })
})
