import { readFileSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"

/**
 * Story 75: the retired "profile privacy is gone" notice is gone from every
 * page. (Sid, 11 Dec: site wording stays as it is; only the notice goes.)
 */
const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")

describe("story 75: the profile privacy notice is gone", () => {
  it("signed-in home no longer renders the notice", () => {
    expect(read("components/home/signed-in-home.tsx")).not.toContain("PrivateTripsPrompt")
  })

  it("no interface copy says profile privacy is gone", () => {
    expect(read("lib/private-trips-prompt.ts")).not.toContain("profile privacy is gone")
  })
})
