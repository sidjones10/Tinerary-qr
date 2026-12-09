/**
 * Guard for private profile columns
 *
 * The database lets the browser roles read only the columns in
 * PUBLIC_PROFILE_COLUMNS from `profiles` (migration 083). Asking for any other
 * column, or `*`, with a browser or cookie-session client fails with
 * "permission denied" and takes the whole query with it, including a query on
 * another table that only embeds `profiles(...)`. Nothing catches that at
 * build time, so this test reads the source instead.
 *
 * A query is treated as server-only when the client it runs on is named for
 * the service role (adminClient, serviceClient, supabaseAdmin, ...), when the
 * file assigns `supabase` from createServiceRoleClient(), or when a comment
 * directly above the query carries the words "service role".
 *
 * If this fails for a new query, read the private columns through
 * `my_profile` (the caller's own row), `admin_profiles` (admins), or a
 * service-role client on the server.
 */
import { describe, it, expect } from "vitest"
import * as fs from "fs"
import * as path from "path"
import { PUBLIC_PROFILE_COLUMNS, PUBLIC_PROFILE_COLUMN_LIST } from "../lib/profile-columns"

const basePath = path.resolve(__dirname, "..")
const SOURCE_DIRS = ["app", "lib", "components", "backend", "hooks", "utils", "providers"]
const SERVICE_CLIENT = /admin|service/i

function sourceFiles(dir: string): string[] {
  const full = path.join(basePath, dir)
  if (!fs.existsSync(full)) return []
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(relative)
    return /\.tsx?$/.test(entry.name) ? [relative] : []
  })
}

/** Top-level column names in a select list; nested embeds, aliases and hints are dropped. */
function columnsOf(selectList: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ""
  for (const char of selectList) {
    if (char === "(") depth++
    else if (char === ")") depth--
    else if (char === "," && depth === 0) {
      parts.push(current)
      current = ""
      continue
    }
    if (depth === 0 && char !== "(" && char !== ")") current += char
  }
  parts.push(current)

  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.includes(":") ? part.slice(part.indexOf(":") + 1) : part))
    .map((part) => part.split("::")[0].split("!")[0].trim())
    .filter((part) => /^([a-z_]+|\*)$/.test(part))
}

const notPublic = (column: string) => !PUBLIC_PROFILE_COLUMN_LIST.includes(column)
const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length

function findViolations(): string[] {
  const violations: string[] = []

  for (const file of SOURCE_DIRS.flatMap(sourceFiles)) {
    const source = fs.readFileSync(path.join(basePath, file), "utf-8")
    const supabaseIsServiceRole = /const supabase = createServiceRoleClient\(\)/.test(source)

    const runsAsServiceRole = (index: number) => {
      const before = source.slice(Math.max(0, index - 400), index)
      const clientExpression = before.slice(before.lastIndexOf("\n", before.trimEnd().length - 1) + 1)
      // the statement's own line(s), plus the comment lines directly above it
      const previousLines = before.split("\n").slice(-4).join("\n")
      return (
        SERVICE_CLIENT.test(clientExpression) ||
        /service role/i.test(previousLines) ||
        (supabaseIsServiceRole && /\bsupabase\s*$/.test(before.trimEnd()))
      )
    }

    // Direct queries: <client>.from("profiles")...
    for (const match of source.matchAll(/\.from\(\s*["']profiles["']\s*\)/g)) {
      const index = match.index ?? 0
      if (runsAsServiceRole(index)) continue

      let chain = source.slice(index + match[0].length, index + match[0].length + 900)
      const nextQuery = chain.search(/\.from\(/)
      if (nextQuery !== -1) chain = chain.slice(0, nextQuery)

      const where = `${file}:${lineOf(source, index)}`

      for (const select of chain.matchAll(/\.select\(\s*(?:`([^`]*)`|"([^"]*)"|'([^']*)'|(\))|([A-Za-z_]+))/g)) {
        const [, backtick, double, single, empty, identifier] = select
        if (identifier) {
          if (identifier !== "PUBLIC_PROFILE_COLUMNS") violations.push(`${where} selects ${identifier}`)
          continue
        }
        const selectList = empty ? "*" : (backtick ?? double ?? single ?? "*")
        const bad = columnsOf(selectList).filter(notPublic)
        if (bad.length) violations.push(`${where} selects ${bad.join(", ")}`)
      }

      for (const filter of chain.matchAll(/\.(?:eq|neq|ilike|like|in|is|not|order|gt|lt|gte|lte)\(\s*["']([a-z_]+)["']/g)) {
        if (notPublic(filter[1])) violations.push(`${where} filters on ${filter[1]}`)
      }

      for (const or of chain.matchAll(/\.or\(\s*[`"']([^`"']*)/g)) {
        const bad = [...or[1].matchAll(/(?:^|,)\s*([a-z_]+)\./g)].map((m) => m[1]).filter(notPublic)
        if (bad.length) violations.push(`${where} filters on ${bad.join(", ")}`)
      }
    }

    // Embedded joins on another table: profiles(...), alias:profiles!hint(...), profiles:user_id(...)
    for (const match of source.matchAll(/profiles\s*(?:!\s*\w+|:\s*\w+)?\s*(?:!inner)?\s*\(([^()]*)\)/g)) {
      const index = match.index ?? 0
      if (/from\(\s*["']$/.test(source.slice(Math.max(0, index - 10), index))) continue

      const bad = columnsOf(match[1]).filter(notPublic)
      if (!bad.length) continue

      const enclosingFrom = source.lastIndexOf(".from(", index)
      if (enclosingFrom !== -1 && runsAsServiceRole(enclosingFrom)) continue

      violations.push(`${file}:${lineOf(source, index)} embeds profiles(${bad.join(", ")})`)
    }
  }

  return violations
}

describe("Profile privacy – private columns stay off browser queries", () => {
  it("no browser or session query reads a private profiles column", () => {
    expect(findViolations()).toEqual([])
  })

  it("the public column list leaves out contact details and account flags", () => {
    for (const column of ["email", "phone", "date_of_birth", "parental_email", "account_type", "is_suspended"]) {
      expect(PUBLIC_PROFILE_COLUMN_LIST).not.toContain(column)
    }
  })

  it("the migration grants exactly the public column list", () => {
    const migration = fs.readFileSync(
      path.join(basePath, "supabase/migrations/083_restrict_profile_columns.sql"),
      "utf-8"
    )
    const grant = /GRANT SELECT \(([^)]*)\)\s+ON profiles TO anon, authenticated/.exec(migration)
    expect(grant).not.toBeNull()

    const granted = grant![1].split(",").map((column) => column.trim()).filter(Boolean)
    expect(granted.sort()).toEqual([...PUBLIC_PROFILE_COLUMN_LIST].sort())
    expect(PUBLIC_PROFILE_COLUMNS.split(", ")).toEqual([...PUBLIC_PROFILE_COLUMN_LIST])
  })
})
