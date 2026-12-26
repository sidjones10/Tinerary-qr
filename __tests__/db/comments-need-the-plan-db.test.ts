import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, one } from "./harness"

/**
 * Migration 144, as the roles the API uses: only people on the plan can write
 * to its chat. Who is on a plan is story 91's rule (tested in
 * on-the-plan-db.test.ts); here it is a short stand-in.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const [OWNER, COHOST, GUEST, OUT, STRANGER] = [1, 2, 3, 4, 5].map(id)
const [PLAN, OTHER] = [10, 11].map(id)

const LIVE = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE people (itinerary_id uuid, user_id uuid, role text);
CREATE FUNCTION trip_extras_role(p_itinerary_id uuid, p_guest_token uuid DEFAULT NULL) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT coalesce((SELECT role FROM people WHERE itinerary_id = p_itinerary_id AND user_id = auth.uid()), 'visitor') $$;
CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid NOT NULL, user_id uuid NOT NULL, parent_comment_id uuid, content text NOT NULL,
  is_edited boolean DEFAULT false, edited_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), hidden_at timestamptz
);
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Comments follow the trip's group" ON comments FOR SELECT USING (hidden_at IS NULL AND (user_id = auth.uid() OR trip_extras_role(itinerary_id) IN ('owner', 'group')));
CREATE POLICY "Authenticated users can create comments" ON comments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own comments" ON comments FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own comments" ON comments FOR DELETE USING (auth.uid() = user_id);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT ALL ON comments TO anon, authenticated;
`

let db: PGlite

beforeEach(async () => {
  db = new PGlite()
  await db.exec(LIVE)
  await db.query("INSERT INTO people VALUES ($1,$2,'owner'),($1,$3,'owner'),($1,$4,'group'),($1,$5,'visitor'),($6,$7,'owner')", [PLAN, OWNER, COHOST, GUEST, OUT, OTHER, GUEST])
})

const apply = () => db.exec(readFileSync("supabase/migrations/144_comments_need_the_plan.sql", "utf8"))

/** Runs as this person through the API; null is signed out. Resolves to how many rows it touched. */
async function run(who: string | null, sql: string, params: unknown[] = []) {
  await as(db, who)
  await db.exec(`SET ROLE ${who ? "authenticated" : "anon"}`)
  try {
    return (await db.query(sql, params)).affectedRows
  } finally {
    await db.exec("RESET ROLE")
  }
}
const post = (who: string | null, plan = PLAN, author = who) =>
  run(who, "INSERT INTO comments (itinerary_id, user_id, content) VALUES ($1,$2,'who is driving?')", [plan, author])
const refused = /row-level security|permission denied/

describe("who can post in a plan's chat", () => {
  it("before: a signed-in stranger could", async () => {
    expect(await post(STRANGER)).toBe(1)
  })

  it("the owner, a co-host and someone on the plan can", async () => {
    await apply()
    for (const who of [OWNER, COHOST, GUEST]) expect(await post(who)).toBe(1)
  })

  it("a stranger, someone who isn't coming, and someone signed out can't", async () => {
    await apply()
    for (const who of [STRANGER, OUT, null]) await expect(post(who, PLAN, who ?? OWNER)).rejects.toThrow(refused)
  })

  it("nobody posts as someone else", async () => {
    await apply()
    await expect(post(GUEST, PLAN, OWNER)).rejects.toThrow(refused)
  })
})

describe("a comment once it is posted", () => {
  beforeEach(async () => {
    await apply()
    await post(GUEST)
  })

  it("its author can change the words and delete it", async () => {
    expect(await run(GUEST, "UPDATE comments SET content = 'i am', is_edited = true, edited_at = now(), updated_at = now()")).toBe(1)
    expect((await one<{ content: string }>(db, "SELECT content FROM comments")).content).toBe("i am")
    expect(await run(GUEST, "DELETE FROM comments")).toBe(1)
  })

  it("can't be moved to another plan or given to someone else, even by its author", async () => {
    await expect(run(GUEST, "UPDATE comments SET itinerary_id = $1", [OTHER])).rejects.toThrow(refused)
    await expect(run(GUEST, "UPDATE comments SET user_id = $1", [OWNER])).rejects.toThrow(refused)
  })

  it("nobody else can change the words", async () => {
    expect(await run(OWNER, "UPDATE comments SET content = 'x'")).toBe(0)
  })
})
