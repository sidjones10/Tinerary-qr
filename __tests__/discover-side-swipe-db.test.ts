/**
 * Story 107: how people enter place mode on discover (a swipe, the → key,
 * the "more [place] plans" button, the place name, the chip) and how many
 * plan opens come from the last swipe. Runs migrations 119, 128, 129, 134
 * and 136 in a real Postgres (PGlite).
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import { metricMap, type MetricRow } from "@/lib/admin-metrics"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (
  id uuid PRIMARY KEY, name text, username text, email text,
  is_admin boolean DEFAULT false, role text DEFAULT 'user', created_at timestamptz DEFAULT now()
);
CREATE FUNCTION is_admin(user_uuid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = user_uuid AND (is_admin OR role = 'admin')) $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, slug text, is_public boolean DEFAULT false,
  show_on_discover boolean DEFAULT false, hidden_from_discover boolean DEFAULT false,
  stolen_from_id uuid, created_at timestamptz DEFAULT now()
);
CREATE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE growth_events (
  id bigint generated always as identity primary key, event_type text not null,
  itinerary_id uuid, user_id uuid, visitor_id uuid, created_at timestamptz not null default now()
);
CREATE TABLE admin_audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, action text, target_id text, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE email_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, bounced_at timestamptz);
CREATE TABLE user_preferences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL, updated_at timestamptz);
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const ADMIN = id(1)
const MAYA = id(2)
const DEVICE = id(50)
const PLAN = id(200)
const VISIT = id(60)

let db: PGlite

const as = (user: string | null) => db.query(`SELECT set_config('test.uid', $1, false)`, [user ?? ""])

async function metrics() {
  await as(ADMIN)
  const rows = (await db.query<MetricRow>(`SELECT * FROM admin_metrics('-infinity', 'infinity', false)`)).rows
  return metricMap(rows)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.query(`INSERT INTO profiles (id, name, username, email, is_admin, role) VALUES ($1, 'sid', 'sid', 'sid@example.com', true, 'admin'), ($2, 'maya', 'maya', 'maya@example.com', false, 'user')`, [ADMIN, MAYA])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover) VALUES ($1, $2, 'lisbon', true, true)`, [PLAN, MAYA])
  for (const n of ["119_admin_numbers", "128_discover_events", "129_discover_views", "134_discover_full_screen", "136_discover_side_swipe"]) {
    await db.exec(readFileSync(`supabase/migrations/${n}.sql`, "utf8"))
  }
  await as(null)
  const enter = (source: string | null, view = "standard") =>
    db.query(`SELECT log_discover_event('place_mode_entered', $1, $2, 'lisbon', $3, $4, $5)`, [PLAN, DEVICE, view, VISIT, source])
  await enter("swipe")
  await enter("swipe", "full")
  await enter("key")
  await enter("button")
  await enter("place_name", "full")
  await enter("made_up")
  // Calls from before this story, with no source, still work.
  await db.query(`SELECT log_discover_event('place_mode_entered', $1, $2, 'lisbon', 'standard', $3)`, [PLAN, DEVICE, VISIT])
  await db.query(`SELECT log_discover_event('card_opened', $1, $2, null, 'full', $3, 'swipe')`, [PLAN, DEVICE, VISIT])
  await db.query(`SELECT log_discover_event('card_opened', $1, $2, null, 'standard', $3, 'swipe')`, [PLAN, DEVICE, VISIT])
  await db.query(`SELECT log_discover_event('card_opened', $1, $2, null, 'standard', $3)`, [PLAN, DEVICE, VISIT])
})

describe("story 107 in admin_metrics()", () => {
  it("counts place mode entered by each way in", async () => {
    const m = await metrics()
    expect(m.discover_place_by_swipe).toBe(2)
    expect(m.discover_place_by_key).toBe(1)
    expect(m.discover_place_by_button).toBe(1)
    expect(m.discover_place_by_place_name).toBe(1)
    expect(m.discover_place_by_chip).toBe(0)
  })

  it("counts plan opens from the last swipe, and still counts every open", async () => {
    const m = await metrics()
    expect(m.discover_opened_by_swipe).toBe(2)
    expect(m.discover_opened_standard).toBe(2)
    expect(m.discover_opened_full).toBe(1)
  })

  it("keeps a made-up source out, and logs the event anyway", async () => {
    const rows = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM discover_events WHERE event_type = 'place_mode_entered' AND source IS NULL`)).rows
    expect(rows[0].n).toBe(2)
  })

  it("anyone can log; only one logger exists", async () => {
    for (const role of ["anon", "authenticated"]) {
      const rows = (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, 'log_discover_event(text, uuid, uuid, text, text, uuid, text)', 'execute') AS ok`, [role])).rows
      expect(rows[0].ok).toBe(true)
    }
    const count = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'log_discover_event'`)).rows
    expect(count[0].n).toBe(1)
  })

  it("the figures stay closed to everyone but admin_metrics()", async () => {
    for (const role of ["anon", "authenticated"]) {
      const rows = (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, 'discover_view_metrics(timestamptz, timestamptz, boolean)', 'execute') AS ok`, [role])).rows
      expect(rows[0].ok).toBe(false)
    }
  })
})
