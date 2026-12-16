/**
 * Story 109: nobody can read a private message they weren't sent.
 * Runs migrations 058, 059 and 137 in a real Postgres (PGlite), with the
 * table grants the live database has, and acts as signed-in people.
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"

const migration = (name: string) => readFileSync(`supabase/migrations/${name}`, "utf8")

// The tables as 057 makes them (its realtime step needs Supabase, so it's left out).
const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY);
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE conversation_participants (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content text NOT NULL, is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
`

// Live, both browser roles hold every table privilege (Supabase's defaults).
const LIVE_GRANTS = `GRANT ALL ON conversations, conversation_participants, messages, profiles TO anon, authenticated;`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const MAYA = id(1)
const JO = id(2)
const STRANGER = id(3)
const NOBODY = id(99)
const CHAT = id(100)

let db: PGlite

async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${uid ? "authenticated" : "anon"};`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`RESET ROLE; RESET test.uid;`)
  }
}

async function setUp(withFix: boolean) {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(migration("058_fix_messaging_rls_recursion.sql"))
  await db.exec(migration("059_add_conversation_delete_policy.sql"))
  await db.exec(LIVE_GRANTS)
  await db.exec(`
    INSERT INTO profiles VALUES ('${MAYA}'), ('${JO}'), ('${STRANGER}');
    INSERT INTO conversations (id) VALUES ('${CHAT}');
    INSERT INTO conversation_participants (conversation_id, user_id) VALUES ('${CHAT}', '${MAYA}'), ('${CHAT}', '${JO}');
    INSERT INTO messages (conversation_id, sender_id, content) VALUES ('${CHAT}', '${MAYA}', 'the surprise is in lisbon');
  `)
  if (withFix) await db.exec(migration("137_private_messages_locked.sql"))
}

describe("before the fix (what is live today)", () => {
  beforeEach(() => setUp(false))

  it("a stranger could find Maya's conversation, join it and read it", async () => {
    const ids = await as<{ id: string }>(STRANGER, "SELECT get_user_conversation_ids($1) AS id", [MAYA])
    expect(ids.map((r) => r.id)).toEqual([CHAT])
    await as(STRANGER, "INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2)", [CHAT, STRANGER])
    const read = await as<{ content: string }>(STRANGER, "SELECT content FROM messages")
    expect(read.map((r) => r.content)).toEqual(["the surprise is in lisbon"])
  })
})

describe("after migration 137", () => {
  beforeEach(() => setUp(true))

  it("a stranger can't join someone else's conversation or read it", async () => {
    await expect(
      as(STRANGER, "INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2)", [CHAT, STRANGER]),
    ).rejects.toThrow(/permission denied/)
    expect(await as(STRANGER, "SELECT content FROM messages")).toEqual([])
  })

  it("conversation ids are only given for your own id", async () => {
    expect(await as(STRANGER, "SELECT get_user_conversation_ids($1) AS id", [MAYA])).toEqual([])
    const own = await as<{ id: string }>(JO, "SELECT get_user_conversation_ids($1) AS id", [JO])
    expect(own.map((r) => r.id)).toEqual([CHAT])
  })

  it("starting a conversation reuses the pair's conversation", async () => {
    const [row] = await as<{ id: string }>(JO, "SELECT start_conversation($1) AS id", [MAYA])
    expect(row.id).toBe(CHAT)
  })

  it("starting a new one adds exactly the two people, and the newcomer sees none of the old messages", async () => {
    const [row] = await as<{ id: string }>(STRANGER, "SELECT start_conversation($1) AS id", [MAYA])
    expect(row.id).not.toBe(CHAT)
    const { rows } = await db.query<{ user_id: string }>(
      "SELECT user_id FROM conversation_participants WHERE conversation_id = $1 ORDER BY user_id",
      [row.id],
    )
    expect(rows.map((r) => r.user_id)).toEqual([MAYA, STRANGER])
    expect(await as(STRANGER, "SELECT content FROM messages")).toEqual([])
  })

  it("refuses yourself, someone who doesn't exist, and anyone signed out", async () => {
    await expect(as(JO, "SELECT start_conversation($1)", [JO])).rejects.toThrow(/pick someone else/)
    await expect(as(JO, "SELECT start_conversation($1)", [NOBODY])).rejects.toThrow(/no such person/)
    await expect(as(null, "SELECT start_conversation($1)", [MAYA])).rejects.toThrow(/permission denied/)
    await expect(as(null, "SELECT get_user_conversation_ids($1)", [MAYA])).rejects.toThrow(/permission denied/)
  })

  it("the browser can't make conversations directly any more", async () => {
    await expect(as(JO, "INSERT INTO conversations DEFAULT VALUES")).rejects.toThrow(/permission denied/)
  })

  it("Jo can read, reply and mark read, but can't change what Maya wrote", async () => {
    expect(await as(JO, "SELECT content FROM messages")).toEqual([{ content: "the surprise is in lisbon" }])
    await as(JO, "INSERT INTO messages (conversation_id, sender_id, content) VALUES ($1, $2, 'got it')", [CHAT, JO])
    await as(JO, "UPDATE messages SET is_read = true WHERE sender_id <> $1", [JO])
    await as(JO, "UPDATE conversations SET updated_at = now() WHERE id = $1", [CHAT])
    await expect(as(JO, "UPDATE messages SET content = 'changed'")).rejects.toThrow(/permission denied/)
    const { rows } = await db.query<{ content: string; is_read: boolean }>(
      "SELECT content, is_read FROM messages WHERE sender_id = $1",
      [MAYA],
    )
    expect(rows).toEqual([{ content: "the surprise is in lisbon", is_read: true }])
  })

  it("a participant can still delete the conversation", async () => {
    await as(JO, "DELETE FROM conversations WHERE id = $1", [CHAT])
    const { rows } = await db.query("SELECT 1 FROM conversation_participants WHERE conversation_id = $1", [CHAT])
    expect(rows).toEqual([])
  })
})
