/**
 * Story 66: cover media rules, run against a real Postgres (PGlite):
 * only the owner sets it, up to 3 photos or 1 video, only files from the
 * trip's own folder, hidden while reported, read on discover only for plans
 * that are on discover, and gone with the trip.
 * The same checks run in plain Postgres with scripts/test-cover-media.sh.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

describe("migration 125: cover media", () => {
  it("passes every check in supabase/tests/cover_media", async () => {
    const db = new PGlite()
    const schema = read("supabase/tests/cover_media/00_schema.sql").replace(/^create extension.*$/m, "")
    await db.exec(schema)
    await db.exec(read("supabase/migrations/125_cover_media.sql"))
    await expect(db.exec(read("supabase/tests/cover_media/01_checks.sql"))).resolves.toBeDefined()
    await db.close()
  }, 60_000)

  it("fails those checks without the migration", async () => {
    const db = new PGlite()
    await db.exec(read("supabase/tests/cover_media/00_schema.sql").replace(/^create extension.*$/m, ""))
    await expect(db.exec(read("supabase/tests/cover_media/01_checks.sql"))).rejects.toThrow()
    await db.close()
  }, 60_000)
})
