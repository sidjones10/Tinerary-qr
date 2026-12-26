/** Migration 139 against a real Postgres (PGlite): no admin rights in the database without the two-step code. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")
const MIGRATION = "supabase/migrations/139_admin_needs_code.sql"

async function run(...files: string[]) {
  const db = new PGlite()
  await db.exec(read("supabase/tests/admin_needs_code/00_schema.sql"))
  for (const file of files) await db.exec(read(file))
  try {
    await db.exec(read("supabase/tests/admin_needs_code/01_checks.sql"))
  } finally {
    await db.close()
  }
}

describe("migration 139: an admin needs their code", () => {
  it("passes every check", async () => {
    await run(MIGRATION)
  }, 60_000)

  it("the undo gives an admin their rights back without a code", async () => {
    await expect(run(MIGRATION, "supabase/rollbacks/139_admin_needs_code.sql")).rejects.toThrow("no code: is_admin: got 1, expected 0")
  }, 60_000)
})
