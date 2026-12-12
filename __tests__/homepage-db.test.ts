/**
 * Story 98: which plans the homepage may feature, run against a real Postgres
 * (PGlite): public and on discover, upcoming or undated, a place, 3+ stops
 * and a cover photo; in Sid's order; dropped by itself when a plan stops
 * passing; and visitors read only the finished list.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

describe("migration 133: homepage featured", () => {
  it("passes every check in supabase/tests/homepage_featured", async () => {
    const db = new PGlite()
    await db.exec(read("supabase/tests/homepage_featured/00_schema.sql"))
    await db.exec(read("supabase/migrations/133_homepage_featured.sql"))
    await expect(db.exec(read("supabase/tests/homepage_featured/01_checks.sql"))).resolves.toBeDefined()
    await db.close()
  }, 60_000)

  it("fails those checks without the migration", async () => {
    const db = new PGlite()
    await db.exec(read("supabase/tests/homepage_featured/00_schema.sql"))
    await expect(db.exec(read("supabase/tests/homepage_featured/01_checks.sql"))).rejects.toThrow()
    await db.close()
  }, 60_000)
})
